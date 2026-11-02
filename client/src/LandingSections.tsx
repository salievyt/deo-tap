import { useEffect, useState } from "react";
import { api } from "./api";
import { type Plan } from "./PlanEditor";
import { FEATURES } from "../../shared/plan-policy.js";
import { subscriptionQuote } from "../../shared/subscription-pricing.js";
import {
  ArrowUpRight,
  Check,
  Building2,
  FileText,
  Waves,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
export function GettingStarted() {
  return (
    <section id="how" className="getting-started">
      <div className="start-heading">
        <div>
          <span className="eyebrow">ПРОСТО НАЧАТЬ</span>
          <h2>
            Три шага.
            <br />
            <span>И ваш бизнес на связи.</span>
          </h2>
        </div>
        <p>
          Создайте цифровое пространство для гостей. <br />
          Начните со страницы или меню по ссылке и QR.
        </p>
      </div>
      <ol className="start-steps">
        {[
          {
            Icon: Building2,
            title: "Добавьте свой бизнес",
            text: "Войдите в кабинет и создайте организацию — пространство для ваших страниц и меню. Или подключитесь с нашей помощью.",
            detail: "Ваш аккаунт → ваша организация",
          },
          {
            Icon: FileText,
            title: "Соберите всё важное",
            text: "Добавьте контакты, ссылки или меню с блюдами. Проверьте, как всё выглядит на телефоне, и опубликуйте.",
            detail: "Страница или меню → публикация",
          },
          {
            Icon: Waves,
            title: "Поделитесь ссылкой и QR",
            text: "После публикации отправляйте ссылку клиентам или разместите QR там, где удобно вашим гостям. Физические NFC-изделия не входят в цифровой пилот.",
            detail: "Ссылка + QR → ваша страница",
          },
        ].map(({ Icon, title, text, detail }, i) => (
          <li className="glass start-step" key={title}>
            <div className="start-step-top">
              <span>0{i + 1}</span>
              <Icon size={28} />
            </div>
            <h3>{title}</h3>
            <p>{text}</p>
            <div className="step-detail">
              {detail}
              <ArrowRight size={16} />
            </div>
          </li>
        ))}
      </ol>
      <div className="start-bottom">
        <span>
          <ShieldCheck size={18} />
          Гостям не нужно устанавливать приложение.
        </span>
        <a className="button primary" href="#pilot">
          Подключить с нашей помощью <ArrowUpRight size={18} />
        </a>
      </div>
    </section>
  );
}
export function Pricing() {
  const [catalog, setCatalog] = useState<Plan[]>([]);
  useEffect(() => {
    let current = true;
    api<{ plans: Plan[] }>("plans")
      .then((r) => {
        if (current) setCatalog(r.plans);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  const priceLabel = (cents: number) =>
    new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(
      cents / 100,
    ) + " сом";
  const plans = [
    {
      name: "Basic",
      tag: "ПРОСТОЕ НАЧАЛО",
      title: "Ваш бизнес — ближе.",
      price: "Условия уточняются",
      detail: "Предварительный план базовых возможностей платформы.",
      features: [
        "Управление ссылками",
        "QR-коды для клиентов",
        "Настройки в кабинете",
      ],
      highlight: false,
    },
    {
      name: "Smart",
      tag: "ДЛЯ КАФЕ И СЕРВИСОВ",
      title: "Больше цифровых возможностей.",
      price: "Стоимость уточняется",
      detail: "Платный тариф для развития цифрового присутствия.",
      features: [
        "Цифровые страницы и меню",
        "Контент на нескольких языках",
        "Расширенные возможности по тарифу",
      ],
      highlight: true,
    },
    {
      name: "Business",
      tag: "ДЛЯ КОМАНД И НЕСКОЛЬКИХ ТОЧЕК",
      title: "Пространство для роста.",
      price: "Стоимость уточняется",
      detail: "Платный тариф для бизнеса с растущими задачами.",
      features: [
        "Совместная работа команды",
        "Управление организациями",
        "Расширенная аналитика — в разработке",
      ],
      highlight: false,
    },
  ];
  return (
    <section id="pricing" className="pricing-section">
      <div className="pricing-heading">
        <span className="eyebrow">ТАРИФЫ DEO TAP</span>
        <h2>
          Начните с нужного.
          <br />
          <span>Растите в своём темпе.</span>
        </h2>
        <p>
          Подписки готовятся к запуску. Сейчас доступно согласованное
          подключение цифровой страницы или меню на 30 дней.
        </p>
      </div>
      <div className="pricing-grid">
        {plans.map((original) => {
          const config = catalog.find(
            (c) => c.id === original.name.toLowerCase(),
          );
          const p = config?.updated_at
            ? {
                ...original,
                name: config.name,
                detail: config.description || original.detail,
                price:
                  config.monthly_price_cents === null
                    ? "По согласованию"
                    : priceLabel(config.monthly_price_cents) + " / месяц",
                features: Object.entries(FEATURES)
                  .filter(
                    ([key]) => config.features[key as keyof typeof FEATURES],
                  )
                  .map(([, label]) => label),
              }
            : original;
          return (
            <article
              className={`glass pricing-card ${p.highlight ? "featured-plan" : ""}`}
              key={p.name}
            >
              <span className="plan-tag">{p.tag}</span>
              <div className="plan-name">
                {p.name}
                {p.highlight && <span>Для кафе</span>}
              </div>
              <h3>{p.title}</h3>
              <p className="plan-description">{p.detail}</p>
              <div className="plan-price">{p.price}</div>
              {config?.monthly_price_cents != null && (
                <p>
                  Год:{" "}
                  {priceLabel(
                    subscriptionQuote(config.monthly_price_cents, "yearly")
                      .total_cents,
                  )}{" "}
                  · −20%
                </p>
              )}
              <ul>
                {p.features.map((f) => (
                  <li key={f}>
                    <Check size={17} />
                    {f}
                  </li>
                ))}
              </ul>
              {config?.enabled === false ? (
                <p className="badge">Подключение закрыто</p>
              ) : (
                <a
                  className={`button ${p.highlight ? "plan-cta" : "secondary"}`}
                  href="#pilot"
                >
                  Согласовать подключение <ArrowUpRight size={17} />
                </a>
              )}
            </article>
          );
        })}
      </div>
      <p className="pricing-note">
        При оплате подписки за год действует скидка 20% от стоимости 12 месяцев.
        Подключение — вручную после согласования цены и оплаты. Состав функций и
        цены задаёт DEO TAP. Цифровой пилот оплачивается отдельно на
        согласованных условиях.
      </p>
    </section>
  );
}
