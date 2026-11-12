import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Menu,
  Minus,
  Plus,
  QrCode,
  ShieldCheck,
  Waves,
  X,
} from "lucide-react";
import { businessDetails as business } from "../../shared/businessDetails";
import "./landing.css";

/* ------------------------------------------------------------------ */
/* Pilot facts. Source: court verdict 20261112-160054 (case.md).       */
/* All prices are pilot hypotheses and are shown as such on the page.  */
/* ------------------------------------------------------------------ */
const PRICE = { setup: 4990, monthly: 1990, stand: 790, points: 20 };
const fmt = (n: number) => new Intl.NumberFormat("ru-RU").format(n);
const exampleStands = 5;
const exampleFirstMonth =
  PRICE.setup + PRICE.monthly + PRICE.stand * exampleStands; // 10 930

const waNumber = business.phone.replace(/\D/g, "");
const inquiry = [
  "Здравствуйте! Хочу узнать про пилот DEO TAP для моего заведения.",
  "Название заведения: ",
  "Адрес в Оше: ",
  "Сколько у вас точек (столы, касса, меню, акции): ",
].join("\n");
const waUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(inquiry)}`;
const mailUrl = `mailto:${business.email}?subject=${encodeURIComponent("DEO TAP — заявка на пилот")}&body=${encodeURIComponent(inquiry)}`;

const nav = [
  ["#problem", "Задача"],
  ["#product", "Продукт"],
  ["#terms", "Условия"],
  ["#pricing", "Тариф"],
  ["#faq", "Вопросы"],
] as const;

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <a
      href="/"
      className={dark ? "lp-logo lp-logo-dark" : "lp-logo"}
      aria-label="DEO TAP — главная"
    >
      <span className="lp-logo-mark">
        <Waves size={18} strokeWidth={2.4} />
      </span>
      <span>
        DEO<span className="lp-logo-light"> TAP</span>
      </span>
    </a>
  );
}

/* ----------------------------- Header ------------------------------ */
function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="lp-nav-wrap">
      <div className="lp-nav">
        <Brand />
        <nav className="lp-nav-links" aria-label="Основная навигация">
          {nav.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="lp-nav-actions">
          <a className="lp-nav-login" href="/app">
            Войти
          </a>
          <a className="lp-btn lp-btn-dark lp-btn-sm" href="#join">
            Записаться на пилот
          </a>
          <button
            className="lp-burger"
            aria-label={open ? "Закрыть меню" : "Открыть меню"}
            aria-expanded={open}
            aria-controls="lp-mobile"
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="lp-mobile" className="lp-mobile" aria-label="Меню на телефоне">
          {nav.map(([href, label]) => (
            <a key={href} href={href} onClick={() => setOpen(false)}>
              {label}
              <ArrowUpRight size={16} />
            </a>
          ))}
          <a href="/app" onClick={() => setOpen(false)}>
            Войти в кабинет
            <ArrowUpRight size={16} />
          </a>
        </nav>
      )}
    </header>
  );
}

/* ------------------------------ Hero ------------------------------- */
const heroCards = [
  { img: "cappuccino", point: "Стол 4", to: "Меню · осень" },
  { img: "cheesecake", point: "Касса", to: "Акция −15%" },
  { img: "americano", point: "Стойка", to: "Меню · кофе" },
  { img: "pasta", point: "Стол 9", to: "Бизнес-ланч" },
  { img: "cocoa", point: "Окно", to: "2GIS · отзывы" },
  { img: "oatmeal", point: "Вход", to: "Instagram" },
  { img: "cappuccino", point: "Стол 2", to: "Меню · осень" },
];

function Hero() {
  return (
    <section className="lp-hero">
      <div className="lp-hero-inner">
        <p className="lp-mono lp-pill-note">
          <span className="lp-dot" />
          Пилот для кафе и кофеен · Ош · 5 мест
        </p>
        <h1>
          Одно касание.
          <br />
          Все ваши QR под контролем.
        </h1>
        <p className="lp-lead">
          DEO TAP управляет NFC-метками и QR-кодами в вашем заведении из одного
          кабинета. Меняйте меню, акции и ссылки без перепечатки — и видите,
          сколько раз открыли каждую точку.
        </p>
        <div className="lp-hero-cta">
          <a className="lp-btn lp-btn-dark" href="#join">
            Записаться на пилот <ArrowUpRight size={18} />
          </a>
          <a className="lp-btn lp-btn-ghost" href="#pricing">
            Смотреть тариф
          </a>
        </div>
        <p className="lp-mono lp-hero-foot">
          Один тариф · 3 функции · письменное соглашение до оплаты
        </p>
      </div>
      <div className="lp-rail" aria-hidden="true">
        <div className="lp-rail-track">
          {heroCards.map((c, i) => (
            <div className="lp-rail-card" key={i}>
              <img
                src={`/images/menu/${c.img}.jpg`}
                alt=""
                loading="lazy"
                width="160"
                height="200"
              />
              <span className="lp-rail-point">{c.point}</span>
              <span className="lp-rail-to">→ {c.to}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="lp-mono lp-rail-caption">
        Иллюстрация: точки заведения и их назначения
      </p>
    </section>
  );
}

/* ----------------------------- Problem ----------------------------- */
function Problem() {
  const items = [
    {
      n: "01",
      t: "Меню изменилось — QR на столах устарел",
      d: "Ссылку, зашитую в напечатанный код, не поправить. Остаётся перепечатывать или переклеивать.",
    },
    {
      n: "02",
      t: "Акция закончилась — наклейки остались",
      d: "Гость сканирует и попадает на прошлогоднее предложение. Это выглядит небрежно.",
    },
    {
      n: "03",
      t: "Непонятно, что вообще сканируют",
      d: "Какой стол, касса или стойка работает — обычный QR этого не показывает.",
    },
  ];
  return (
    <section id="problem" className="lp-dark lp-section">
      <div className="lp-dark-inner">
        <h2 className="lp-h2 lp-center">
          Печатный QR. Но с управлением.
        </h2>
        <p className="lp-sub lp-center">
          Обычный QR бесплатен и отлично работает, пока у вас одна ссылка,
          которая не меняется. Сложности начинаются, когда точек несколько, а
          информация обновляется.
        </p>
        <div className="lp-grid-3">
          {items.map((i) => (
            <article className="lp-dcard" key={i.n}>
              <span className="lp-mono lp-dcard-n">{i.n}</span>
              <h3>{i.t}</h3>
              <p>{i.d}</p>
            </article>
          ))}
        </div>
        <div className="lp-honest">
          <ShieldCheck size={20} />
          <p>
            <strong>Честно о границах.</strong> Если у вас одна точка и ссылка
            не меняется — бесплатного QR достаточно, и мы так и скажем. DEO TAP
            нужен там, где точек несколько и их назначение приходится менять. Мы
            проверяем это на реальных заведениях Оша, поэтому набираем пилот, а
            не продаём «готовую платформу».
          </p>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- Product ----------------------------- */
function MockPoints() {
  const rows = [
    ["Стол 1", "Меню · осень", "активна"],
    ["Стол 2", "Меню · осень", "активна"],
    ["Касса", "Акция −15%", "активна"],
    ["Окно", "2GIS · отзывы", "активна"],
  ];
  return (
    <div className="lp-mock" aria-hidden="true">
      <div className="lp-mock-bar">
        <span className="lp-mono">Точки · 4 из {PRICE.points}</span>
        <span className="lp-chip">+ Новая точка</span>
      </div>
      {rows.map(([p, d, s]) => (
        <div className="lp-mock-row" key={p}>
          <span className="lp-mock-ico">
            <QrCode size={15} />
          </span>
          <b>{p}</b>
          <span className="lp-mock-dest">{d}</span>
          <span className="lp-chip lp-chip-ok">{s}</span>
        </div>
      ))}
    </div>
  );
}

function MockEdit() {
  return (
    <div className="lp-mock" aria-hidden="true">
      <div className="lp-mock-bar">
        <span className="lp-mono">Точка · Касса</span>
        <span className="lp-chip lp-chip-ok">активна</span>
      </div>
      <div className="lp-field">
        <small>Было</small>
        <span className="lp-strike">tap.deo-core.codes/p/akciya-letom</span>
      </div>
      <div className="lp-field lp-field-new">
        <small>Стало</small>
        <span>tap.deo-core.codes/p/akciya-osen</span>
      </div>
      <div className="lp-mock-save">
        <span>Метка на кассе не меняется</span>
        <span className="lp-chip lp-chip-dark">Сохранить</span>
      </div>
    </div>
  );
}

function MockStats() {
  const bars = [
    ["Стол 1", 82],
    ["Касса", 64],
    ["Стол 2", 41],
    ["Окно", 18],
  ] as const;
  return (
    <div className="lp-mock" aria-hidden="true">
      <div className="lp-mock-bar">
        <span className="lp-mono">Открытия по точкам</span>
        <span className="lp-chip">Пример данных</span>
      </div>
      {bars.map(([p, v]) => (
        <div className="lp-bar" key={p}>
          <span>{p}</span>
          <div>
            <i style={{ width: `${v}%` }} />
          </div>
          <b>{v}</b>
        </div>
      ))}
    </div>
  );
}

function Product() {
  const feats = [
    {
      n: "01",
      t: "Создайте точки и привяжите метки",
      d: "Стол, касса, стойка, окно — каждой точке свой NFC-стенд или QR. До 20 точек на заведение.",
      mock: <MockPoints />,
    },
    {
      n: "02",
      t: "Меняйте назначение из кабинета",
      d: "Новое меню, акция, страница отзывов — меняете ссылку за минуту. Физическая метка остаётся на месте.",
      mock: <MockEdit />,
    },
    {
      n: "03",
      t: "Смотрите открытия по каждой точке",
      d: "Видите, какие места гости действительно касаются, и принимаете решения по цифрам, а не по ощущениям.",
      mock: <MockStats />,
    },
  ];
  return (
    <section id="product" className="lp-dark lp-section lp-product">
      <div className="lp-dark-inner">
        <h2 className="lp-h2 lp-center">
          Создать. Изменить. <span className="lp-dim">Измерить.</span>
        </h2>
        <p className="lp-sub lp-center">
          Три функции в пилоте. Только то, что нужно, чтобы проверить ценность.
        </p>
        <div className="lp-feats">
          {feats.map((f, i) => (
            <article
              className={`lp-feat ${i % 2 ? "lp-feat-rev" : ""}`}
              key={f.n}
            >
              <div className="lp-feat-copy">
                <span className="lp-mono">{f.n}</span>
                <h3>{f.t}</h3>
                <p>{f.d}</p>
              </div>
              <div className="lp-feat-visual">{f.mock}</div>
            </article>
          ))}
        </div>
        <p className="lp-mono lp-center lp-dim lp-fine">
          Изображения интерфейса — иллюстрации. Названия и числа в них
          вымышлены.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------ Terms ------------------------------ */
function Terms() {
  const cards = [
    {
      t: "Условия — до оплаты",
      d: "Цена, состав работ, возврат, отключение, обработка данных посетителей — в коротком письменном соглашении. Платите после того, как всё прочитали.",
    },
    {
      t: "Стенды — после предоплаты",
      d: "Мы заказываем NFC-стенды под вашу предоплату, а не на склад. Срок поставки фиксируем в соглашении до перевода.",
    },
    {
      t: "Реальный исполнитель",
      d: `${business.legalName}, ИНН ${business.taxId}. Реквизиты и контакты — в подвале сайта. Отвечаем лично, в WhatsApp и по email.`,
    },
    {
      t: "Что считаем, а что нет",
      d: "Статистика — количество открытий каждой точки. Что именно фиксируется и сколько хранится, описано в соглашении и на странице конфиденциальности.",
    },
  ];
  return (
    <section id="terms" className="lp-light lp-section">
      <div className="lp-inner">
        <h2 className="lp-h2 lp-center">
          Что вы можете проверить
          <br />
          до первого платежа
        </h2>
        <p className="lp-sub lp-center">
          Мы не показываем чужие логотипы и не рисуем отзывы. У нас пока нет
          клиентов — поэтому условия должны быть понятнее, чем у остальных.
        </p>
        <div className="lp-grid-2">
          {cards.map((c) => (
            <article className="lp-lcard" key={c.t}>
              <span className="lp-lcard-check">
                <Check size={16} strokeWidth={3} />
              </span>
              <h3>{c.t}</h3>
              <p>{c.d}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ Scope ------------------------------ */
function Scope() {
  return (
    <section className="lp-light lp-section lp-scope-sec">
      <div className="lp-inner lp-scope">
        <div>
          <h2 className="lp-h2">
            Три функции.
            <br />
            Ничего лишнего.
          </h2>
          <p className="lp-sub">
            Мы сознательно не обещаем «всё для маркетинга». Сначала проверяем,
            что эти три вещи вам действительно нужны и вы готовы за них
            платить.
          </p>
        </div>
        <div className="lp-scope-lists">
          <div>
            <span className="lp-mono">В ПИЛОТЕ</span>
            <ul>
              <li>
                <Check size={16} /> Управляемые NFC/QR-ссылки с физическими
                носителями
              </li>
              <li>
                <Check size={16} /> Удалённая смена назначения из кабинета
              </li>
              <li>
                <Check size={16} /> Статистика открытий по каждой точке
              </li>
            </ul>
          </div>
          <div>
            <span className="lp-mono">НЕ В ПИЛОТЕ</span>
            <ul className="lp-off">
              <li>
                <Minus size={16} /> Интеграции с CRM
              </li>
              <li>
                <Minus size={16} /> Программы лояльности
              </li>
              <li>
                <Minus size={16} /> White label
              </li>
              <li>
                <Minus size={16} /> Сложная автоматизация
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------- Pricing ----------------------------- */
function Pricing() {
  return (
    <section id="pricing" className="lp-light lp-section lp-pricing">
      <div className="lp-inner">
        <h2 className="lp-h2 lp-center">Один тариф. Понятный счёт.</h2>
        <p className="lp-sub lp-center">
          Цены пилота проверяются на реальных заведениях. Итог для вас
          фиксируется в соглашении до оплаты.
        </p>
        <article className="lp-plan">
          <div className="lp-plan-head">
            <div>
              <span className="lp-mono">ТАРИФ</span>
              <h3>DEO TAP Business</h3>
              <p>Для одного заведения · до {PRICE.points} управляемых точек</p>
            </div>
            <span className="lp-chip lp-chip-dark">Пилот · Ош</span>
          </div>
          <div className="lp-plan-prices">
            <div>
              <b>
                {fmt(PRICE.setup)} <small>сом</small>
              </b>
              <span>подключение и настройка, один раз</span>
            </div>
            <div>
              <b>
                {fmt(PRICE.monthly)} <small>сом / мес</small>
              </b>
              <span>подписка за заведение</span>
            </div>
            <div>
              <b>
                {fmt(PRICE.stand)} <small>сом / шт.</small>
              </b>
              <span>NFC-стенд на стол, по необходимости</span>
            </div>
          </div>
          <ul className="lp-plan-list">
            {[
              "Кабинет управления точками",
              "Смена назначения без замены носителей",
              "Статистика открытий по точкам",
              "Поддержка при запуске и в работе",
              "Письменное соглашение до оплаты",
            ].map((f) => (
              <li key={f}>
                <Check size={16} />
                {f}
              </li>
            ))}
          </ul>
          <div className="lp-plan-example">
            <span className="lp-mono">ПРИМЕР РАСЧЁТА</span>
            <p>
              {exampleStands} стендов в первый месяц: {fmt(PRICE.setup)} +{" "}
              {fmt(PRICE.stand * exampleStands)} + {fmt(PRICE.monthly)} ={" "}
              <strong>{fmt(exampleFirstMonth)} сом</strong>. Дальше —{" "}
              {fmt(PRICE.monthly)} сом в месяц.
            </p>
          </div>
          <a className="lp-btn lp-btn-dark lp-btn-block" href="#join">
            Записаться на пилот <ArrowUpRight size={18} />
          </a>
        </article>
        <p className="lp-mono lp-center lp-fine">
          Цены — гипотезы пилота и могут быть пересмотрены по итогам
          проверки. Для участников действует то, что записано в соглашении.
        </p>
      </div>
    </section>
  );
}

/* ----------------------------- Process ----------------------------- */
function Process() {
  const steps = [
    ["Короткий разговор", "Выясняем, сколько у вас точек и что приходится менять. Если вам это не нужно — скажем прямо."],
    ["Соглашение", "Цена, возврат, отключение, данные посетителей. Читаете и подтверждаете до оплаты."],
    ["Предоплата и заказ стендов", "После предоплаты заказываем носители. Срок — тот, что указан в соглашении."],
    ["Настройка и запуск", "Заводим точки, привязываем метки, проверяем на ваших столах вместе с вами."],
    ["Работа и итоги", "Месяц вы пользуетесь кабинетом. Затем смотрим, что менялось и что показала статистика, и решаете, продолжать ли."],
  ];
  return (
    <section className="lp-dark lp-section">
      <div className="lp-dark-inner">
        <h2 className="lp-h2 lp-center">Как проходит пилот</h2>
        <p className="lp-sub lp-center">
          Пять шагов. Платёж — только после второго.
        </p>
        <ol className="lp-steps">
          {steps.map(([t, d], i) => (
            <li key={t}>
              <span className="lp-mono">0{i + 1}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------- FAQ ------------------------------- */
const faq = [
  [
    "Чем это лучше бесплатного QR?",
    "Не лучше, если точка одна и ссылка не меняется. Разница появляется, когда точек несколько и назначение меняется: меню, акции, ссылки. Тогда вместо перепечатки вы меняете адрес в кабинете, а ещё видите открытия по каждой точке.",
  ],
  [
    "Гостям нужно устанавливать приложение?",
    "Нет. NFC-стенд открывается касанием телефона, QR — камерой. Гость сразу попадает на нужную страницу.",
  ],
  [
    "Что будет со старыми QR, если я поменяю ссылку?",
    "Метка и QR содержат постоянный адрес DEO TAP. Меняется только то, куда он ведёт, — сама метка остаётся прежней.",
  ],
  [
    "А если мне не подойдёт?",
    "Условия возврата и отключения мы записываем в соглашении до оплаты. Если вы не согласны с ними — платить не нужно.",
  ],
  [
    "Что вы знаете о моих гостях?",
    "В пилоте мы считаем открытия точек. Конкретный состав данных и сроки хранения описаны на странице конфиденциальности и в соглашении.",
  ],
  [
    "Кто стоит за DEO TAP?",
    `${business.legalName}, проект DEO-CORE. Мы только начинаем и открыто называем это пилотом. Реквизиты и контакты указаны внизу страницы.`,
  ],
];

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="lp-light lp-section">
      <div className="lp-inner lp-narrow">
        <h2 className="lp-h2 lp-center">Частые вопросы</h2>
        <div className="lp-faq">
          {faq.map(([q, a], i) => (
            <div className="lp-faq-item" key={q}>
              <button
                aria-expanded={open === i}
                aria-controls={`faq-${i}`}
                onClick={() => setOpen(open === i ? null : i)}
              >
                {q}
                {open === i ? <Minus size={18} /> : <Plus size={18} />}
              </button>
              {open === i && (
                <p id={`faq-${i}`} role="region">
                  {a}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------- CTA ------------------------------- */
function Join() {
  return (
    <section id="join" className="lp-join-wrap">
      <div className="lp-join">
        <h2>
          Станьте одним из первых
          <br />
          <em>пяти заведений.</em>
        </h2>
        <p>
          Пишем в WhatsApp или на email. Ответим лично, расскажем, подойдёт ли
          DEO TAP вашему заведению, и пришлём соглашение до любой оплаты.
        </p>
        <a
          className="lp-btn lp-btn-light lp-join-btn"
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Написать в WhatsApp <ArrowUpRight size={18} />
        </a>
        <a className="lp-join-mail" href={mailUrl}>
          или на {business.email}
        </a>
      </div>
    </section>
  );
}

/* ------------------------------ Footer ----------------------------- */
function SiteFooter() {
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
  ].filter(([, v]) => Boolean(v));
  return (
    <footer className="lp-footer" aria-label="Информация о DEO TAP">
      <div className="lp-footer-cols">
        <div>
          <h4>Продукт</h4>
          <a href="#product">Возможности</a>
          <a href="#pricing">Тариф</a>
          <a href="#terms">Условия</a>
        </div>
        <div>
          <h4>Платформа</h4>
          <a href="/app">Кабинет</a>
          <a href="/app?mode=register">Создать аккаунт</a>
          <a href="/privacy">Конфиденциальность</a>
        </div>
        <div id="business-details">
          <h4>Контакты и реквизиты</h4>
          {details.map(([label, value]) => (
            <p key={label}>
              <span>{label}</span>
              {label === "Телефон" ? (
                <a href={`tel:${value}`}>{value}</a>
              ) : label === "Email" ? (
                <a href={`mailto:${value}`}>{value}</a>
              ) : (
                value
              )}
            </p>
          ))}
        </div>
      </div>
      <div className="lp-wordmark" aria-hidden="true">
        deotap
      </div>
      <div className="lp-footer-bottom">
        <Brand />
        <span>
          © {new Date().getFullYear()} DEO TAP / DEO-CORE
        </span>
        <img
          src="/images/brand/madebydeo.svg"
          width="632"
          height="128"
          alt="Made by DEO"
        />
      </div>
    </footer>
  );
}

export function Landing() {
  useEffect(() => {
    if (location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <div className="lp" id="top">
      <Header />
      <main id="main">
        <Hero />
        <Problem />
        <Product />
        <Terms />
        <Scope />
        <Pricing />
        <Process />
        <Faq />
        <Join />
      </main>
      <SiteFooter />
    </div>
  );
}
