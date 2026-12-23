/** Public vocabulary for the PARAHUB «Витрина» (skills, craft, business). */
import { badRequest } from './http.js';
export const SHOWCASE_PURPOSES = ['dating', 'business', 'both'];
export const SHOWCASE_CATEGORIES = [
  { id: 'design', label: 'Дизайн' },
  { id: 'music', label: 'Музыка' },
  { id: 'photo', label: 'Фото и видео' },
  { id: 'it', label: 'IT и цифровые продукты' },
  { id: 'food', label: 'Кулинария' },
  { id: 'sport', label: 'Спорт и здоровье' },
  { id: 'education', label: 'Образование' },
  { id: 'beauty', label: 'Красота' },
  { id: 'craft', label: 'Ремёсла и дело руками' },
  { id: 'business', label: 'Своё дело и услуги' },
  { id: 'other', label: 'Другое' },
];
export const SHOWCASE_CATEGORY_IDS = SHOWCASE_CATEGORIES.map((item) => item.id);

export function validBusinessLink(value) {
  const link = String(value || '').trim();
  if (!link) return '';
  if (link.length > 250 || !/^https:\/\/[^\s]+$/i.test(link)) {
    throw badRequest('Ссылка должна начинаться с https:// и быть короче 250 символов');
  }
  return link;
}
