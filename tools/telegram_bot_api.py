"""Minimal Telegram Bot API client over a local SOCKS5 proxy (no extra deps)."""
import http.client
import json
import os
import socket
import ssl

TOKEN = os.environ["TELEGRAM_BOT_TOKEN"]
HOST = "api.telegram.org"


def socks5_connect(host, port, timeout=30):
    s = socket.create_connection(("127.0.0.1", 10808), timeout=timeout)
    s.settimeout(timeout)
    s.sendall(b"\x05\x01\x00")
    if s.recv(2) != b"\x05\x00":
        raise RuntimeError("socks handshake failed")
    # Use a local DNS lookup and an IPv4 SOCKS target: the local proxy is
    # more reliable with ATYP=1 than with domain names.
    ip = socket.gethostbyname(host)
    s.sendall(b"\x05\x01\x00\x01" + socket.inet_aton(ip) + port.to_bytes(2, "big"))
    r = s.recv(4)
    if len(r) < 4 or r[1] != 0:
        raise RuntimeError("socks connect failed: %r" % (r,))
    if r[3] == 1:
        s.recv(4 + 2)
    elif r[3] == 3:
        n = s.recv(1)[0]
        s.recv(n + 2)
    elif r[3] == 4:
        s.recv(16 + 2)
    return s


def api(method, params=None, timeout=90):
    s = socks5_connect(HOST, 443, timeout)
    ctx = ssl.create_default_context()
    ss = ctx.wrap_socket(s, server_hostname=HOST)
    ss.settimeout(timeout)
    path = "/bot" + TOKEN + "/" + method
    body = b""
    headers = ["Host: api.telegram.org", "Connection: close", "Accept: application/json"]
    if params is None:
        req = "GET " + path + " HTTP/1.1\r\n" + "\r\n".join(headers) + "\r\n\r\n"
    else:
        body = json.dumps(params).encode()
        headers += ["Content-Type: application/json", "Content-Length: " + str(len(body))]
        req = "POST " + path + " HTTP/1.1\r\n" + "\r\n".join(headers) + "\r\n\r\n"
    ss.sendall(req.encode() + body)
    resp = http.client.HTTPResponse(ss)
    resp.begin()
    raw = resp.read()
    ss.close()
    data = json.loads(raw.decode("utf-8"))
    if not data.get("ok"):
        raise RuntimeError(method + ": " + str(data.get("description")))
    return data.get("result")


if __name__ == "__main__":
    try:
        me = api("getMe")
        print("getMe ok:", me.get("first_name"), "@" + str(me.get("username")))
        print("menu:", json.dumps(api("getChatMenuButton"), ensure_ascii=False)[:300])
    except Exception as e:
        print("ERR", str(e)[:300])

