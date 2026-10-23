import { useId, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  Download,
  MessageCircle,
  QrCode,
} from "lucide-react";
import { businessDetails } from "./businessDetails";
import "./paymentInstructions.css";

type PaymentInstructionsProps = {
  orderId?: string;
  clientName?: string;
  agreedAmountSom?: number;
  paymentsEnabled?: boolean;
};

const merchantRecipient = "ИП Салиев Я.";
const merchantQrPath = "/payment/merchant-qr.jpg";

export function PaymentInstructions({
  orderId,
  clientName,
  agreedAmountSom,
  paymentsEnabled = false,
}: PaymentInstructionsProps = {}) {
  const [shown, setShown] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const panelId = useId();
  const amount =
    typeof agreedAmountSom === "number" &&
    Number.isFinite(agreedAmountSom) &&
    agreedAmountSom > 0
      ? `${new Intl.NumberFormat("ru-RU").format(agreedAmountSom)} сом`
      : null;
  const message = [
    "Здравствуйте! Прошу проверить поступление перевода за согласованный заказ DEO TAP.",
    ...(orderId ? [`Заказ: ${orderId}`] : ["Заказ / название бизнеса: "]),
    ...(clientName ? [`Клиент: ${clientName}`] : []),
    ...(amount ? [`Согласованная сумма: ${amount}`] : ["Сумма перевода: "]),
    "Дата и время перевода: ",
  ].join("\n");
  const contactUrl = `https://wa.me/${businessDetails.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
  const agreementUrl = `https://wa.me/${businessDetails.phone.replace(/\D/g, "")}?text=${encodeURIComponent(`Здравствуйте! Хочу согласовать задачу и условия подключения DEO TAP.${orderId ? ` Заказ: ${orderId}.` : ""}`)}`;

  return (
    <section
      id="payment"
      className="payment-instructions"
      aria-labelledby={`${panelId}-title`}
    >
      <div className="payment-intro">
        <span className="payment-heading-icon">
          <QrCode size={22} />
        </span>
        <div>
          <h2 id={`${panelId}-title`}>Уже согласовали заказ?</h2>
          <p>
            После согласования задачи, суммы, сроков и условий можно оплатить по
            банковскому QR.
          </p>
        </div>
      </div>
      {paymentsEnabled ? (
        <button
          type="button"
          className="payment-reveal"
          aria-expanded={shown}
          aria-controls={panelId}
          onClick={() => setShown(!shown)}
        >
          <span>
            {shown
              ? "Скрыть реквизиты оплаты"
              : "Заказ согласован — показать QR"}
          </span>
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      ) : (
        <div className="payment-pending">
          <p>
            Сейчас можно обсудить задачу и оформить заявку. Порядок оплаты и
            реквизиты согласуем с вами перед переводом.
          </p>
          <a
            className="text-link"
            href={agreementUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Согласовать заказ <ArrowUpRight size={16} />
          </a>
        </div>
      )}
      {paymentsEnabled && shown && (
        <div id={panelId} className="payment-panel">
          <div className="payment-qr-column">
            {imageFailed ? (
              <p className="payment-image-error" role="status">
                Не удалось загрузить QR. Свяжитесь с DEO TAP, чтобы получить
                реквизиты.
              </p>
            ) : (
              <>
                <a
                  href={merchantQrPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Открыть оригинал банковского QR для оплаты DEO TAP"
                >
                  <img
                    src={merchantQrPath}
                    alt="Банковский QR 1business. Получатель: ИП Салиев Я. Расчётный счёт в сомах, окончание 7201."
                    width="576"
                    height="1280"
                    onError={() => setImageFailed(true)}
                  />
                </a>
                <a
                  className="payment-save"
                  href={merchantQrPath}
                  download="DEO-TAP-payment-qr.jpg"
                >
                  <Download size={15} />
                  Сохранить QR
                </a>
              </>
            )}
          </div>
          <div className="payment-details">
            <span className="payment-label">ОПЛАТА СОГЛАСОВАННОГО ЗАКАЗА</span>
            <h3>
              Проверьте получателя
              <br />
              перед переводом.
            </h3>
            <dl className="payment-requisites">
              <div>
                <dt>Получатель в банковском приложении</dt>
                <dd>{merchantRecipient}</dd>
              </div>
              <div>
                <dt>Расчётный счёт</dt>
                <dd>KGS ··7201</dd>
              </div>
              <div>
                <dt>Сумма</dt>
                <dd>{amount ?? "Согласованная с DEO TAP"}</dd>
              </div>
              {orderId && (
                <div>
                  <dt>Номер заказа</dt>
                  <dd>{orderId}</dd>
                </div>
              )}
            </dl>
            <ol>
              <li>
                Откройте оплату по QR в банковском приложении. Сохранённое
                изображение можно выбрать, если приложение это поддерживает.
              </li>
              <li>
                Сверьте получателя «{merchantRecipient}» и согласованную сумму в
                сомах. Затем подтвердите перевод в приложении банка.
              </li>
              <li>
                Сообщите нам номер заказа или название бизнеса, сумму и время
                перевода.
              </li>
            </ol>
            <p className="payment-confirmation">
              Поступление проверяется вручную по банковской операции. Нажатие
              кнопки и сообщение о переводе сами по себе не подтверждают оплату.
            </p>
            <a
              className="button dark"
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle size={18} />
              Сообщить о переводе
              <ArrowUpRight size={17} />
            </a>
            <a
              className="payment-email"
              href={`mailto:${businessDetails.email}?subject=${encodeURIComponent(`DEO TAP — проверка перевода${orderId ? `, заказ ${orderId}` : ""}`)}&body=${encodeURIComponent(message)}`}
            >
              Или написать на {businessDetails.email}
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
