import { ArrowUpRight, Waves } from "lucide-react";
import { businessDetails as business } from "./businessDetails";
export function Footer() {
  const details = [
    ["Исполнитель", business.legalName],
    ["ИНН", business.taxId],
    ["Дата регистрации", business.registrationDate],
    ["Номер регистрации", business.registrationNumber],
    ["Адрес регистрации", business.registeredAddress],
    ["Фактический адрес", business.businessAddress],
    ["Телефон", business.phone],
    ["Email", business.email],
    ["Режим работы", business.workingHours],
  ].filter(([, value]) => Boolean(value));
  return (
    <footer
      id="footer"
      className="site-footer compact-footer balanced-footer"
      aria-label="Информация о DEO TAP"
    >
      <div className="cf-top">
        <div className="cf-brand">
          <a className="logo" href="/" aria-label="DEO TAP — главная">
            <span className="logo-icon">
              <Waves size={23} />
            </span>
            <span>
              DEO<span className="logo-light"> TAP</span>
            </span>
          </a>
          <p>NFC, QR и цифровые страницы для бизнеса.</p>
        </div>
        <div className="cf-links">
          <nav className="cf-nav" aria-label="О продукте">
            <h2>О продукте</h2>
            <a href="#possibilities">
              Возможности <ArrowUpRight size={14} />
            </a>
            <a href="#how">
              Как начать <ArrowUpRight size={14} />
            </a>
            <a href="#pricing">
              Тарифы <ArrowUpRight size={14} />
            </a>
          </nav>
          <nav className="cf-nav" aria-label="Платформа">
            <h2>Платформа</h2>
            <a href="/app">
              Личный кабинет <ArrowUpRight size={14} />
            </a>
            <a href="/app?mode=register">
              Создать аккаунт <ArrowUpRight size={14} />
            </a>
            <a href="/privacy">
              Конфиденциальность <ArrowUpRight size={14} />
            </a>
          </nav>
        </div>
      </div>
      {details.length > 0 && (
        <section
          id="business-details"
          className="cf-legal"
          aria-labelledby="business-details-title"
        >
          <h2 id="business-details-title">Контакты и реквизиты</h2>
          <dl>
            {details.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {label === "Телефон" ? (
                    <a href={`tel:${value}`}>{value}</a>
                  ) : label === "Email" ? (
                    <a href={`mailto:${value}`}>{value}</a>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div id="footer-credits" className="cf-bottom">
        <span>
          © {new Date().getFullYear()} DEO TAP{" "}
          <span className="cf-project">/ DEO-CORE</span>
        </span>
        <img
          className="cf-maker"
          src="/images/brand/madebydeo.svg"
          width="632"
          height="128"
          alt="Made by DEO"
        />
      </div>
    </footer>
  );
}
