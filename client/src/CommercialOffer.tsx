import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Coffee,
  MessageCircle,
  QrCode,
} from "lucide-react";
import {
  emailInquiryUrl,
  formatPilotPrice,
  pilotOffers,
  whatsappInquiryUrl,
} from "./commercial";
import "./commercial.css";

export function PilotOffer() {
  return (
    <section id="pilot" className="pilot-section" aria-labelledby="pilot-title">
      <div className="pilot-heading">
        <div>
          <span className="eyebrow">ПИЛОТ НА 30 ДНЕЙ · С ПОМОЩЬЮ DEO TAP</span>
          <h2 id="pilot-title">
            Ваш бизнес.
            <br />
            <span>Уже по ссылке.</span>
          </h2>
        </div>
        <p>
          Пришлите материалы — поможем собрать страницу или меню. Вы увидите
          результат и согласуете публикацию.
        </p>
      </div>
      <div className="pilot-grid">
        {pilotOffers.map((offer) => {
          const Icon = offer.id === "menu" ? Coffee : QrCode;
          return (
            <article
              key={offer.id}
              className={`glass pilot-card pilot-card-${offer.id}`}
            >
              <div className="pilot-card-top">
                <span>{offer.audience}</span>
                <Icon size={26} strokeWidth={1.5} />
              </div>
              <h3>{offer.name}</h3>
              <p className="pilot-description">{offer.description}</p>
              <div className="pilot-price">
                {formatPilotPrice(offer.priceSom)}
                <span>
                  {offer.priceSom === null
                    ? "Уточним после короткого знакомства"
                    : "Разово за настройку и 30 дней пилота"}
                </span>
              </div>
              <ul>
                {offer.features.map((feature) => (
                  <li key={feature}>
                    <Check size={16} />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              <div className="pilot-result">
                <span>ЧТО ВЫ ПОЛУЧИТЕ</span>
                <p>{offer.result}</p>
              </div>
              <a
                className={`button ${offer.id === "menu" ? "primary" : "dark"}`}
                href={whatsappInquiryUrl(offer)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Обсудить в WhatsApp <ArrowUpRight size={18} />
              </a>
              <a className="pilot-email" href={emailInquiryUrl(offer)}>
                Или написать на email <ArrowRight size={14} />
              </a>
            </article>
          );
        })}
      </div>
      <div className="pilot-agreement" aria-labelledby="pilot-agreement-title">
        <h3 id="pilot-agreement-title">
          Условия подключения — до начала работы.
        </h3>
        <ol>
          <li>
            <strong>Согласуем задачу.</strong> Вы присылаете тексты, логотип,
            ссылки и фотографии, которые можно использовать. После знакомства с
            материалами фиксируем состав работ, итоговую сумму и срок подготовки
            в переписке.
          </li>
          <li>
            <strong>Покажем результат.</strong> Подготовим страницу или меню в
            выбранном объёме. Один раунд правок включён; дополнительные задачи и
            их стоимость согласуем отдельно.
          </li>
          <li>
            <strong>Опубликуем с вашего одобрения.</strong> От даты публикации
            идут 30 дней размещения и поддержки. Продолжение обсуждаем отдельно,
            автоматического продления нет.
          </li>
          <li>
            <strong>Уточним порядок оплаты.</strong> Сумму, этап оплаты, условия
            отмены заказа и возврата согласуем письменно до перевода.
          </li>
        </ol>
      </div>
      <div className="pilot-next glass">
        <span className="pilot-contact-icon">
          <MessageCircle size={23} />
        </span>
        <div>
          <h3>Начнём с вашего бизнеса.</h3>
          <p>
            Напишите, чем вы занимаетесь, и приложите меню или ссылки. До оплаты
            согласуем объём работ, сроки, размещение и итоговую стоимость.
          </p>
        </div>
        <a
          className="text-link"
          href={whatsappInquiryUrl()}
          target="_blank"
          rel="noopener noreferrer"
        >
          Задать вопрос <ArrowUpRight size={18} />
        </a>
      </div>
      <p className="pilot-note">
        Подготовка начинается после согласования задачи и получения материалов.
        Пилот включает 30 дней размещения и поддержки с публикации; дальнейшее
        размещение согласуется отдельно, автоматического продления нет.
        Изготовление и установка NFC-изделий, печать QR и переводы не входят в
        цифровой пилот. Переход в WhatsApp открывает подготовленный текст:
        сообщение отправляете вы.
      </p>
    </section>
  );
}

export const CommercialOffer = PilotOffer;
