import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Waves,
  Check,
  ShieldCheck,
  ScanLine,
  Link,
  Menu,
  X,
  Coffee,
  MapPin,
  Phone,
  ShoppingBag,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { GettingStarted, Pricing } from "./LandingSections";
import { Footer } from "./Footer";
import { PilotOffer } from "./CommercialOffer";
import { PaymentInstructions } from "./PaymentInstructions";
const hostedLaunch = import.meta.env.VITE_HOSTED_SIWC === "1";
const businesses = [
  {
    name: "Кафе и рестораны",
    short: "Аруу кофе",
    category: "КАФЕ · ОШ",
    headline: "Ваше меню. Всегда актуальное.",
    description:
      "Меню с блюдами, ценами и наличием. Гость открывает его по QR или ссылке — без приложения.",
    action: "Меню для гостей",
    icon: Coffee,
    mark: "A.",
    tone: "cafe",
    items: [
      ["Латте", "190"],
      ["Капучино", "180"],
      ["Матча", "220"],
    ],
  },
  {
    name: "Магазины",
    short: "FORMA store",
    category: "МАГАЗИН · ОШ",
    headline: "Всё о магазине. В одной точке.",
    description:
      "Соберите сайт, контакты и адрес на одной странице. Разместите QR на стойке, витрине или упаковке.",
    action: "Сайт и контакты",
    icon: ShoppingBag,
    mark: "F.",
    tone: "store",
    items: [
      ["Новая коллекция", ""],
      ["Наш сайт", ""],
      ["Как нас найти", ""],
    ],
  },
  {
    name: "Услуги и студии",
    short: "Точка красоты",
    category: "СТУДИЯ · ОШ",
    headline: "Меньше поиска. Больше контакта.",
    description:
      "Помогите клиенту найти ваш телефон, мессенджер и адрес. Одна страница объединяет нужные ссылки.",
    action: "Связаться со студией",
    icon: Sparkles,
    mark: "Т.",
    tone: "studio",
    items: [
      ["Связаться с нами", ""],
      ["Наши услуги", ""],
      ["Адрес студии", ""],
    ],
  },
];
function Brand() {
  return (
    <a href="/" className="logo" aria-label="DEO TAP — главная">
      <span className="logo-icon">
        <Waves size={23} />
      </span>
      <span>
        DEO<span className="logo-light"> TAP</span>
      </span>
    </a>
  );
}
export function Landing() {
  const [view, setView] = useState<"page" | "menu">("page"),
    [business, setBusiness] = useState(0),
    [mobile, setMobile] = useState(false),
    [demoNote, setDemoNote] = useState("");
  const b = businesses[business];
  useEffect(() => {
    if (location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  function selectBusiness(index: number) {
    setBusiness(index);
    setView("page");
    setDemoNote("");
  }
  return (
    <div className="landing editorial-landing" id="top">
      <header className="glass site-nav">
        <Brand />
        <nav aria-label="Основная навигация">
          <a href="#possibilities">Возможности</a>
          <a href="#demo">Попробовать</a>
          <a href="#how">Как начать</a>
          <a href="#pilot">Подключение</a>
        </nav>
        <div className="ed-nav-actions">
          <a className="button dark small" href="/app">
            Кабинет <ArrowUpRight size={17} />
          </a>
          <button
            className="icon-button ed-menu-toggle"
            aria-label={mobile ? "Закрыть навигацию" : "Открыть навигацию"}
            aria-expanded={mobile}
            aria-controls="site-mobile-nav"
            onClick={() => setMobile(!mobile)}
          >
            {mobile ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
        {mobile && (
          <nav
            id="site-mobile-nav"
            className="ed-mobile-nav"
            aria-label="Навигация на телефоне"
          >
            {[
              ["#possibilities", "Возможности"],
              ["#demo", "Попробовать"],
              ["#how", "Как начать"],
              ["#pilot", "Подключение"],
            ].map(([href, title]) => (
              <a key={href} href={href} onClick={() => setMobile(false)}>
                {title}
                <ArrowUpRight size={16} />
              </a>
            ))}
          </nav>
        )}
      </header>
      <main id="main">
        <section className="ed-hero">
          <div className="ed-hero-copy">
            <span className="eyebrow">
              <span className="ed-dot" />
              DEO TAP / ЦИФРОВОЙ ЗАПУСК ДЛЯ БИЗНЕСА
            </span>
            <h1>
              Одно
              <br />
              <span>касание.</span>
              <br />
              Весь ваш
              <br className="ed-title-break" /> бизнес.
            </h1>
            <p>
              Меню, контакты и страницы бизнеса. <br />
              Всё важное для гостей — по ссылке и QR.
            </p>
            <div className="ed-actions">
              <a className="button primary" href="#pilot">
                Подключить свой бизнес <ArrowUpRight size={19} />
              </a>
              <a
                className="text-link"
                href={hostedLaunch ? "/demo/menu" : "#demo"}
                target={hostedLaunch ? "_blank" : undefined}
                rel={hostedLaunch ? "noopener noreferrer" : undefined}
              >
                {hostedLaunch ? "Открыть демо меню" : "Увидеть в действии"}{" "}
                <ArrowRight size={18} />
              </a>
            </div>
            <div className="ed-hero-note">
              <ShieldCheck size={17} />
              <span>Начинаем с цифровых страниц и QR. Без приложения.</span>
            </div>
          </div>
          <div className="ed-scene" id="demo">
            <div className="ed-scene-orbit" aria-hidden="true" />
            <span className="ed-scene-label">ОФЛАЙН ВСТРЕЧАЕТ ОНЛАЙН</span>
            <div className="ed-floating glass">
              <span className="ed-signal">
                <Waves size={22} />
              </span>
              <div>
                <strong>Коснитесь возможностей.</strong>
                <span>Попробуйте страницу ниже ↓</span>
              </div>
            </div>
            <div className={`ed-device ${b.tone}`}>
              <div className="ed-device-top" aria-hidden="true">
                <span>9:41</span>
                <span className="ed-island" />
                <span>● ▰</span>
              </div>
              <div
                className="ed-demo-tabs"
                role="group"
                aria-label="Демонстрация продукта"
              >
                <button
                  aria-pressed={view === "page"}
                  onClick={() => {
                    setView("page");
                    setDemoNote("");
                  }}
                >
                  Страница
                </button>
                <button
                  aria-pressed={view === "menu"}
                  onClick={() => {
                    setView("menu");
                    setBusiness(0);
                    setDemoNote("");
                  }}
                >
                  Меню
                </button>
              </div>
              <div className="ed-phone-screen" key={`${view}-${business}`}>
                {view === "page" ? (
                  <>
                    <div className="ed-demo-cover">
                      <span>ДЕМОНСТРАЦИЯ</span>
                      <div className="ed-demo-mark">{b.mark}</div>
                      <span className="ed-cover-line" aria-hidden="true" />
                    </div>
                    <div className="ed-demo-content">
                      <span className="ed-micro">{b.category}</span>
                      <h2>{b.short}</h2>
                      <p>
                        {business === 0
                          ? "Кофе, встречи и любимые места."
                          : business === 1
                            ? "Вещи, которые остаются с вами."
                            : "Время, которое вы дарите себе."}
                      </p>
                      <button
                        className="ed-demo-primary"
                        onClick={() => {
                          if (business === 0) {
                            setView("menu");
                            setDemoNote("");
                          } else
                            setDemoNote(
                              "Это пример кнопки. На своей странице вы укажете настоящий адрес сайта или мессенджера.",
                            );
                        }}
                      >
                        {b.action}
                        <ArrowUpRight size={16} />
                      </button>
                      <div className="ed-demo-secondary">
                        <button
                          onClick={() =>
                            setDemoNote(
                              "Здесь будет номер, который владелец добавит на свою страницу.",
                            )
                          }
                        >
                          <Phone size={14} />
                          Контакты
                        </button>
                        <button
                          onClick={() =>
                            setDemoNote(
                              "Здесь будет ссылка на карту с адресом вашего бизнеса.",
                            )
                          }
                        >
                          <MapPin size={14} />
                          Адрес
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="ed-demo-menu">
                    <button
                      className="ed-demo-back"
                      onClick={() => {
                        setView("page");
                        setDemoNote("");
                      }}
                    >
                      <ArrowLeft size={13} />
                      Страница кафе
                    </button>
                    <span className="ed-micro">ДЕМОНСТРАЦИЯ МЕНЮ</span>
                    <h2>
                      Кофе?
                      <br />
                      Всегда да.
                    </h2>
                    <div className="ed-coffee-art" aria-hidden="true">
                      <Coffee size={72} strokeWidth={1} />
                      <span>СВАРЕНО С ЛЮБОВЬЮ</span>
                    </div>
                    <h3>Любимые напитки</h3>
                    {businesses[0].items.map(([title, price]) => (
                      <div className="ed-drink" key={title}>
                        <span>{title}</span>
                        <strong>{price} сом</strong>
                      </div>
                    ))}
                  </div>
                )}
                {demoNote && (
                  <p className="ed-demo-note" role="status">
                    {demoNote}
                  </p>
                )}
                <span className="ed-demo-footer">
                  ПРИМЕР · СДЕЛАНО С DEO TAP
                </span>
              </div>
            </div>
            <div
              className="ed-product-tag"
              aria-label="Иллюстрация NFC-изделия"
            >
              <Waves size={29} />
              <div>
                <strong>DEO TAP</strong>
                <span>TOUCH. CONNECT. GO.</span>
              </div>
              <ArrowUpRight size={20} />
            </div>
            <div className="ed-demo-caption">
              <span className="ed-dot" />
              Интерактивный пример · нажимайте кнопки
            </div>
          </div>
        </section>
        <div className="ed-strip" aria-label="Возможности DEO TAP">
          <span>
            <Waves size={19} />
            QR + ссылка
          </span>
          <span>
            <Link size={18} />
            Ссылка для гостей
          </span>
          <span>
            <Coffee size={19} />
            Цифровое меню
          </span>
          <span>
            <ScanLine size={19} />
            Всё в одном кабинете
          </span>
        </div>
        <section id="possibilities" className="ed-usecases">
          <div className="ed-section-heading">
            <div>
              <span className="eyebrow">ВАШ БИЗНЕС. ВАШ СЦЕНАРИЙ.</span>
              <h2>
                Ваш бизнес.
                <br />
                <span>Большая точка контакта.</span>
              </h2>
            </div>
            <p>
              На столике, у кассы или на стойке.
              <br />
              QR там, где вашему гостю удобно.
            </p>
          </div>
          <div className="ed-usecase-layout">
            <div
              className="ed-case-list"
              role="group"
              aria-label="Примеры для бизнеса"
            >
              {businesses.map((item, index) => (
                <button
                  key={item.name}
                  className={
                    business === index ? "ed-case selected" : "ed-case"
                  }
                  aria-pressed={business === index}
                  onClick={() => selectBusiness(index)}
                >
                  <span className="ed-case-number">0{index + 1}</span>
                  <item.icon size={23} />
                  <span>{item.name}</span>
                  <ArrowUpRight size={20} />
                </button>
              ))}
            </div>
            <article className={`ed-case-panel glass ${b.tone}`}>
              <span className="ed-micro">
                ПРИМЕР ПРИМЕНЕНИЯ / 0{business + 1}
              </span>
              <b.icon
                className="ed-case-art"
                size={135}
                strokeWidth={0.7}
                aria-hidden="true"
              />
              <h3>{b.headline}</h3>
              <p>{b.description}</p>
              <a className="text-link" href="#demo">
                Посмотреть пример <ArrowUpRight size={18} />
              </a>
            </article>
          </div>
        </section>
        <section className="ed-control">
          <div className="ed-control-copy">
            <span className="eyebrow">
              ОТ СТРАНИЦЫ К МЕНЮ. В ОДНОМ ПРОСТРАНСТВЕ.
            </span>
            <h2>
              Одна ссылка.
              <br />
              <span>
                Следующий шаг —<br />
                за вами.
              </span>
            </h2>
            <p>
              Страница бизнеса или меню — выберите подходящий сценарий. Сейчас
              запускаем цифровой пилот со ссылкой и QR. Физические NFC-изделия в
              подключение не входят.
            </p>
            <a className="text-link" href="/app">
              Открыть кабинет <ArrowUpRight size={18} />
            </a>
          </div>
          <div className="ed-control-visual">
            <div className="ed-routing-card">
              <div className="ed-routing-header">
                <span className="ed-routing-icon">
                  <Waves size={24} />
                </span>
                <div>
                  <strong>Точка контакта с гостями</strong>
                  <small>Пример сценария DEO TAP</small>
                </div>
                <Check size={18} />
              </div>
              <div className="ed-route-line" aria-hidden="true" />
              <span className="ed-route-label">ВЫБЕРИТЕ НАЗНАЧЕНИЕ · ДЕМО</span>
              <div className="ed-route-options">
                <button
                  aria-pressed={view === "page"}
                  onClick={() => {
                    setView("page");
                    setDemoNote("");
                  }}
                >
                  <Link size={21} />
                  <span>Страница бизнеса</span>
                  <span className="ed-route-radio" />
                </button>
                <button
                  aria-pressed={view === "menu"}
                  onClick={() => {
                    setView("menu");
                    setBusiness(0);
                    setDemoNote("");
                  }}
                >
                  <Coffee size={21} />
                  <span>Электронное меню</span>
                  <span className="ed-route-radio" />
                </button>
              </div>
              <div className="ed-route-result" role="status">
                <Check size={15} />
                {view === "page"
                  ? "В примере выбрана страница бизнеса"
                  : "В примере выбрано электронное меню"}
              </div>
              <a href="#demo" className="ed-route-preview">
                Посмотреть результат <ChevronRight size={15} />
              </a>
            </div>
            <span className="ed-control-footnote">
              Демонстрация интерфейса. В цифровой пилот входят страница или меню
              и QR.
            </span>
          </div>
        </section>
        <GettingStarted />
        <PilotOffer />
        <PaymentInstructions />
        <Pricing />
      </main>
      <Footer />
    </div>
  );
}
