import crypto from 'node:crypto';
import { db, uid, now } from './db.js';
import { HttpError } from './http.js';

const RP_NAME = 'PARAHUB';
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const b64u = (value) => Buffer.from(value).toString('base64url');
const unb64u = (value) => Buffer.from(String(value || ''), 'base64url');
const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

function publicOrigin() {
  return new URL(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').origin;
}

function rpId() {
  return new URL(publicOrigin()).hostname;
}

/**
 * Tiny CBOR reader, enough for WebAuthn authenticator data / attestation
 * objects: integers, bytes, text, arrays, maps, tags and simple values.
 */
function decodeCbor(input, start = 0, depth = 0) {
  if (!Buffer.isBuffer(input) || depth > 40 || start >= input.length) {
    throw new Error('CBOR: bad input');
  }
  let offset = start;
  const initial = input[offset++];
  const major = initial >> 5;
  const additional = initial & 31;
  let length;
  if (additional < 24) length = additional;
  else if (additional === 24) {
    if (offset + 1 > input.length) throw new Error('CBOR: truncated length');
    length = input[offset++];
  } else if (additional === 25) {
    if (offset + 2 > input.length) throw new Error('CBOR: truncated length');
    length = input.readUInt16BE(offset);
    offset += 2;
  } else if (additional === 26) {
    if (offset + 4 > input.length) throw new Error('CBOR: truncated length');
    length = input.readUInt32BE(offset);
    offset += 4;
  } else if (additional === 27) {
    if (offset + 8 > input.length) throw new Error('CBOR: truncated length');
    length = Number(input.readBigUInt64BE(offset));
    offset += 8;
  } else {
    throw new Error('CBOR: indefinite length is not supported');
  }

  if (major === 0) return { value: length, offset };
  if (major === 1) return { value: -1 - length, offset };
  if (major === 2) {
    if (offset + length > input.length) throw new Error('CBOR: truncated bytes');
    return { value: input.subarray(offset, offset + length), offset: offset + length };
  }
  if (major === 3) {
    if (offset + length > input.length) throw new Error('CBOR: truncated text');
    return { value: input.subarray(offset, offset + length).toString('utf8'), offset: offset + length };
  }
  if (major === 4) {
    const result = [];
    for (let i = 0; i < length; i += 1) {
      const entry = decodeCbor(input, offset, depth + 1);
      result.push(entry.value);
      offset = entry.offset;
    }
    return { value: result, offset };
  }
  if (major === 5) {
    const result = new Map();
    for (let i = 0; i < length; i += 1) {
      const key = decodeCbor(input, offset, depth + 1);
      const value = decodeCbor(input, key.offset, depth + 1);
      result.set(key.value, value.value);
      offset = value.offset;
    }
    return { value: result, offset };
  }
  if (major === 6) {
    return decodeCbor(input, offset, depth + 1);
  }
  if (major === 7) {
    if (additional === 20) return { value: false, offset };
    if (additional === 21) return { value: true, offset };
    if (additional === 22) return { value: null, offset };
    if (additional === 23) return { value: undefined, offset };
    if (additional === 25) {
      // Half-precision floats are not used by authenticator data.
      throw new Error('CBOR: half float is not supported');
    }
    if (additional === 26) {
      if (offset + 4 > input.length) throw new Error('CBOR: truncated float');
      return { value: input.readFloatBE(offset), offset: offset + 4 };
    }
    if (additional === 27) {
      if (offset + 8 > input.length) throw new Error('CBOR: truncated double');
      return { value: input.readDoubleBE(offset), offset: offset + 8 };
    }
  }
  throw new Error('CBOR: unsupported value');
}

function parseAuthenticatorData(input) {
  if (!Buffer.isBuffer(input) || input.length < 37) throw new Error('Authenticator data is too short');
  const rpIdHash = Buffer.from(input.subarray(0, 32));
  const flags = input[32];
  const signCount = input.readUInt32BE(33);
  let offset = 37;
  let credentialId = null;
  let coseKey = null;
  if (flags & 0x40) {
    if (input.length < offset + 18) throw new Error('Attested credential data is truncated');
    const idLength = input.readUInt16BE(offset + 16);
    offset += 18;
    if (input.length < offset + idLength) throw new Error('Credential id is truncated');
    credentialId = Buffer.from(input.subarray(offset, offset + idLength));
    offset += idLength;
    const key = decodeCbor(input, offset);
    coseKey = key.value;
  }
  return {
    rpIdHash,
    flags,
    signCount,
    userPresent: Boolean(flags & 0x01),
    userVerified: Boolean(flags & 0x04),
    credentialId,
    coseKey,
  };
}

function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new Error('COSE key is not a map');
  const kty = cose.get(1);
  const alg = cose.get(3);
  let jwk;
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y)) throw new Error('EC2 coordinates are missing');
    jwk = { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) };
  } else if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) throw new Error('RSA key is missing');
    jwk = { kty: 'RSA', n: b64u(n), e: b64u(e) };
  } else if (kty === 1 && alg === -8 && cose.get(-1) === 6) {
    const x = cose.get(-2);
    if (!Buffer.isBuffer(x)) throw new Error('OKP key is missing');
    jwk = { kty: 'OKP', crv: 'Ed25519', x: b64u(x) };
  } else {
    throw new Error('Authenticator uses an unsupported key type');
  }
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  return { jwk, alg, key };
}

function verifyAlgorithmSignature(alg, key, data, signature) {
  try {
    if (alg === -7) return crypto.verify('sha256', data, { key, dsaEncoding: 'der' }, signature);
    if (alg === -257) return crypto.verify('RSA-SHA256', data, key, signature);
    if (alg === -8) return crypto.verify(null, data, key, signature);
  } catch {
    return false;
  }
  return false;
}

function createChallenge(kind, userId = null) {
  const at = now();
  db.prepare('DELETE FROM admin_passkey_challenges WHERE expires_at <= ? OR (used_at IS NOT NULL AND used_at < ?)').run(
    at,
    at - 24 * 60 * 60 * 1000,
  );
  const id = uid();
  const challenge = crypto.randomBytes(32).toString('base64url');
  db.prepare(
    'INSERT INTO admin_passkey_challenges (id, challenge, kind, user_id, created_at, expires_at) VALUES (?,?,?,?,?,?)',
  ).run(id, challenge, kind, userId, at, at + CHALLENGE_TTL_MS);
  return { id, challenge, expiresAt: at + CHALLENGE_TTL_MS };
}

function consumeChallenge(id, kind, userId = null) {
  const row = db.prepare('SELECT * FROM admin_passkey_challenges WHERE id = ?').get(String(id || ''));
  if (!row || row.kind !== kind || row.used_at || row.expires_at <= now()) {
    throw new HttpError(400, 'passkey_challenge_invalid', 'Срок проверки passkey истёк — попробуйте снова');
  }
  if (userId && row.user_id !== userId) {
    throw new HttpError(400, 'passkey_challenge_invalid', 'Срок проверки passkey истёк — попробуйте снова');
  }
  const claimed = db
    .prepare('UPDATE admin_passkey_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL')
    .run(now(), row.id);
  if (!claimed.changes) {
    throw new HttpError(400, 'passkey_challenge_invalid', 'Срок проверки passkey истёк — попробуйте снова');
  }
  return row;
}

function parseClientData(response, expectedType, expectedChallenge) {
  if (!response || typeof response !== 'object') throw new HttpError(400, 'passkey_invalid', 'Некорректный ответ passkey');
  let clientData;
  try {
    clientData = JSON.parse(unb64u(response.clientDataJSON).toString('utf8'));
  } catch {
    throw new HttpError(400, 'passkey_invalid', 'Не удалось прочитать данные passkey');
  }
  if (
    clientData.type !== expectedType ||
    clientData.challenge !== expectedChallenge ||
    clientData.origin !== publicOrigin()
  ) {
    throw new HttpError(400, 'passkey_invalid', 'Passkey не соответствует этому сайту');
  }
  return clientData;
}

function transportList(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((item) => ['usb', 'nfc', 'ble', 'hybrid', 'internal'].includes(item)).slice(0, 8);
}

export function passkeyView(row) {
  if (!row) return null;
  let transports = [];
  try {
    transports = JSON.parse(row.transports || '[]');
  } catch {
    transports = [];
  }
  return {
    id: row.credential_id,
    name: row.name || 'Passkey',
    alg: row.alg,
    transports,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || null,
  };
}

export function listPasskeys(userId) {
  return db
    .prepare('SELECT * FROM admin_passkeys WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId)
    .map(passkeyView);
}

export function removePasskey(userId, credentialId) {
  const result = db
    .prepare('DELETE FROM admin_passkeys WHERE credential_id = ? AND user_id = ?')
    .run(String(credentialId || ''), userId);
  if (!result.changes) throw new HttpError(404, 'passkey_not_found', 'Passkey не найден');
  return true;
}

export function registrationOptions(admin) {
  const challenge = createChallenge('register', admin.id);
  const existing = db.prepare('SELECT * FROM admin_passkeys WHERE user_id = ?').all(admin.id);
  return {
    challengeId: challenge.id,
    expiresAt: challenge.expiresAt,
    publicKey: {
      challenge: challenge.challenge,
      rp: { name: RP_NAME, id: rpId() },
      user: {
        id: b64u(admin.id),
        name: admin.email,
        displayName: admin.name || 'Владелец PARAHUB',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
        { type: 'public-key', alg: -8 },
      ],
      timeout: 60_000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      excludeCredentials: existing.map((row) => ({
        type: 'public-key',
        id: row.credential_id,
        ...(row.transports ? { transports: JSON.parse(row.transports || '[]') } : {}),
      })),
    },
  };
}

export function verifyRegistration(admin, challengeId, credential, requestedName = '') {
  const challenge = consumeChallenge(challengeId, 'register', admin.id);
  try {
    if (!credential || credential.type !== 'public-key' || !credential.response) {
      throw new Error('Wrong credential type');
    }
    const clientData = parseClientData(credential.response, 'webauthn.create', challenge.challenge);
    if (clientData.crossOrigin === true) throw new Error('Cross-origin registration');
    const attestation = decodeCbor(unb64u(credential.response.attestationObject)).value;
    if (!(attestation instanceof Map)) throw new Error('Wrong attestation object');
    const authDataBuffer = attestation.get('authData');
    if (!Buffer.isBuffer(authDataBuffer)) throw new Error('Authenticator data is missing');
    const authData = parseAuthenticatorData(authDataBuffer);
    if (!authData.userPresent || !authData.userVerified) throw new Error('User verification is required');
    if (!crypto.timingSafeEqual(authData.rpIdHash, sha256(rpId()))) throw new Error('Wrong RP ID');
    if (!authData.credentialId || !authData.coseKey) throw new Error('Credential data is missing');
    const credentialId = b64u(authData.credentialId);
    if (credential.id && credential.id !== credentialId) throw new Error('Credential id mismatch');
    if (db.prepare('SELECT 1 AS x FROM admin_passkeys WHERE credential_id = ?').get(credentialId)) {
      throw new HttpError(409, 'passkey_exists', 'Этот passkey уже добавлен');
    }
    const { jwk, alg } = coseToJwk(authData.coseKey);
    const transports = transportList(credential.response.transports);
    const name = String(requestedName || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Passkey';
    db.prepare(
      `INSERT INTO admin_passkeys
         (credential_id, user_id, public_key_jwk, alg, sign_count, transports, name, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(credentialId, admin.id, JSON.stringify(jwk), alg, authData.signCount || 0, JSON.stringify(transports), name, now());
    return passkeyView(db.prepare('SELECT * FROM admin_passkeys WHERE credential_id = ?').get(credentialId));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'passkey_invalid', 'Не удалось проверить passkey — попробуйте ещё раз');
  }
}

export function authenticationOptions() {
  const credentials = db
    .prepare(
      `SELECT p.credential_id, p.transports
         FROM admin_passkeys p JOIN users u ON u.id = p.user_id
        WHERE u.is_admin = 1
        ORDER BY p.created_at DESC`,
    )
    .all();
  if (!credentials.length) {
    throw new HttpError(400, 'passkey_unavailable', 'Сначала добавьте passkey в админке после входа по паролю');
  }
  const challenge = createChallenge('login');
  return {
    challengeId: challenge.id,
    expiresAt: challenge.expiresAt,
    publicKey: {
      challenge: challenge.challenge,
      rpId: rpId(),
      timeout: 60_000,
      userVerification: 'required',
      allowCredentials: credentials.map((row) => {
        let transports = [];
        try {
          transports = JSON.parse(row.transports || '[]');
        } catch {
          transports = [];
        }
        return { type: 'public-key', id: row.credential_id, transports };
      }),
    },
  };
}

export function verifyAuthentication(challengeId, credential) {
  const challenge = consumeChallenge(challengeId, 'login');
  try {
    if (!credential || credential.type !== 'public-key' || !credential.response) {
      throw new Error('Wrong credential type');
    }
    const row = db
      .prepare(
        `SELECT p.*, u.is_admin, u.id AS owner_id
           FROM admin_passkeys p JOIN users u ON u.id = p.user_id
          WHERE p.credential_id = ?`,
      )
      .get(String(credential.id || ''));
    if (!row || !row.is_admin) throw new Error('Unknown admin passkey');
    const clientData = parseClientData(credential.response, 'webauthn.get', challenge.challenge);
    if (clientData.crossOrigin === true) throw new Error('Cross-origin authentication');
    const authenticatorData = unb64u(credential.response.authenticatorData);
    const signature = unb64u(credential.response.signature);
    const authData = parseAuthenticatorData(authenticatorData);
    if (!authData.userPresent || !authData.userVerified) throw new Error('User verification is required');
    if (!crypto.timingSafeEqual(authData.rpIdHash, sha256(rpId()))) throw new Error('Wrong RP ID');
    const publicKey = crypto.createPublicKey({ key: JSON.parse(row.public_key_jwk), format: 'jwk' });
    const signedData = Buffer.concat([authenticatorData, sha256(unb64u(credential.response.clientDataJSON))]);
    if (!verifyAlgorithmSignature(row.alg, publicKey, signedData, signature)) {
      throw new Error('Bad signature');
    }
    const signCount = Math.max(Number(row.sign_count) || 0, authData.signCount || 0);
    db.prepare('UPDATE admin_passkeys SET sign_count = ?, last_used_at = ? WHERE credential_id = ?').run(
      signCount,
      now(),
      row.credential_id,
    );
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.owner_id);
    if (!user || !user.is_admin) throw new Error('Admin account was not found');
    return user;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(401, 'passkey_invalid', 'Не удалось войти по passkey — попробуйте пароль');
  }
}
