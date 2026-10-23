import { businessDetails } from "./businessDetails";

export type PilotOfferId = "page" | "menu";

export type PilotOffer = {
  id: PilotOfferId;
  number: string;
  name: string;
  audience: string;
  description: string;
  priceSom: number | null;
  features: string[];
  result: string;
};

// These are service offers for a manually agreed pilot, not subscription plans.
// The launch prices and 30-day scope are approved for this pilot.
export const pilotOffers: PilotOffer[] = [
  {
    id: "page",
    number: "01",
    name: "Страница бизнеса",
    audience: "ДЛЯ МАГАЗИНОВ И УСЛУГ",
    description:
      "Контакты, ссылки и главное о вашем бизнесе — на одной странице.",
    priceSom: 2900,
    features: [
      "Одна страница, до 8 блоков",
      "Ваш логотип, описание и контакты",
      "Один язык, материалы заказчика",
      "QR-код и ссылка на страницу",
      "Один раунд правок перед публикацией",
      "30 дней размещения и поддержки",
    ],
    result:
      "Готовая страница для клиентов и QR-код, который можно разместить у кассы или на визитке.",
  },
  {
    id: "menu",
    number: "02",
    name: "Цифровое меню",
    audience: "ДЛЯ КАФЕ И КОФЕЕН",
    description: "Ваши блюда, фотографии и цены — в удобном меню для телефона.",
    priceSom: 4900,
    features: [
      "Одно меню, до 30 позиций",
      "Категории, цены и наличие",
      "Один язык, фото и тексты заказчика",
      "QR-код и ссылка на меню",
      "Один раунд правок перед публикацией",
      "30 дней размещения и поддержки",
    ],
    result:
      "Готовое меню по ссылке и QR-код, чтобы гости открывали его на телефоне.",
  },
];

export function formatPilotPrice(priceSom: number | null): string {
  return priceSom === null
    ? "По согласованию"
    : `${new Intl.NumberFormat("ru-RU").format(priceSom)} сом`;
}

export function pilotInquiryText(offer?: PilotOffer): string {
  return [
    "Здравствуйте! Хочу подключить DEO TAP.",
    offer
      ? `Интересует: ${offer.name}.`
      : "Нужна помощь с выбором страницы или меню.",
    ...(offer && offer.priceSom !== null
      ? [`Стоимость настройки на сайте: ${formatPilotPrice(offer.priceSom)}.`]
      : []),
    "Мой бизнес: ",
    "Город: ",
    "Интересует пилот на 30 дней. Подскажите сроки подготовки и порядок оплаты после согласования материалов.",
  ].join("\n");
}

export function whatsappInquiryUrl(offer?: PilotOffer): string {
  const number = businessDetails.phone.replace(/\D/g, "");
  return `https://wa.me/${number}?text=${encodeURIComponent(pilotInquiryText(offer))}`;
}

export function emailInquiryUrl(offer?: PilotOffer): string {
  return `mailto:${businessDetails.email}?subject=${encodeURIComponent(`DEO TAP — ${offer?.name ?? "заявка на подключение"}`)}&body=${encodeURIComponent(pilotInquiryText(offer))}`;
}
