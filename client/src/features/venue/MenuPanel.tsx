import { useState } from "react";
import { venueFetch, type Setup } from "../../shared/venue";
import { ActionButton, ErrorBox, errorText } from "./ui";
import type { SetupProps } from "./Venue";

export function MenuPanel({
  org,
  setup,
  onSetup,
  onOpenMenus,
}: SetupProps & { onOpenMenus: () => void }) {
  const [menu, setMenu] = useState<string>(
    setup.menu_id ? String(setup.menu_id) : "",
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const current = setup.menus.find((m) => m.id === setup.menu_id);
  return (
    <div className="ds-stack">
      <ErrorBox error={error} />
      {notice && (
        <div className="ds-alert ds-alert-ok" role="status">
          {notice}
        </div>
      )}
      <section className="ds-card ds-stack">
        <h2>Меню заведения</h2>
        <p className="ds-muted ds-small">
          Привязанное меню видят гости на странице стола, а официант добавляет
          из него позиции в счёт. Используется опубликованная версия: черновые
          изменения появятся после публикации. Цена позиции фиксируется в счёте
          в момент добавления и не меняется, если позже изменить цену в меню.
        </p>
        {setup.menus.length === 0 ? (
          <div className="ds-alert ds-alert-warn">
            Нет опубликованных меню. Создайте и опубликуйте меню в разделе
            «Меню», затем вернитесь сюда.
          </div>
        ) : (
          <form
            className="venue-inline-form"
            onSubmit={(e) => e.preventDefault()}
          >
            <label className="ds-field">
              Привязанное меню
              <select
                className="ds-select"
                value={menu}
                onChange={(e) => setMenu(e.target.value)}
              >
                <option value="">Не привязано</option>
                {setup.menus.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                    {m.kind === "store" ? " (магазин)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <ActionButton
              type="submit"
              className="ds-btn ds-btn-primary"
              disabled={menu === (setup.menu_id ? String(setup.menu_id) : "")}
              onAction={async () => {
                setError("");
                setNotice("");
                try {
                  onSetup(
                    await venueFetch<Setup>(`venue/${org}/settings`, {
                      method: "PATCH",
                      body: { menu_id: menu ? Number(menu) : null },
                    }),
                  );
                  setNotice(
                    menu ? "Меню привязано к заведению." : "Меню отвязано.",
                  );
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              Сохранить
            </ActionButton>
          </form>
        )}
        <p className="ds-small">
          {current ? (
            <>
              Сейчас: <strong>{current.title}</strong>
            </>
          ) : (
            "Меню не привязано — гости увидят только кнопки вызова, а официант не сможет добавить позиции."
          )}
        </p>
        <div className="ds-row">
          <button type="button" className="ds-btn" onClick={onOpenMenus}>
            Редактировать меню и наличие
          </button>
          <a href="/wiki/setup-menu" target="_blank" rel="noopener">
            Инструкция: привязка меню
          </a>
        </div>
      </section>
    </div>
  );
}
