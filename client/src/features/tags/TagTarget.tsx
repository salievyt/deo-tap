import { useState } from "react";
import { type DigitalPage, type DigitalMenu, type Tag } from "../../shared/api";
export function TagTarget({
  pages,
  menus,
  tag,
}: {
  pages: DigitalPage[];
  menus: DigitalMenu[];
  tag?: Tag;
}) {
  const [kind, setKind] = useState(
    tag?.target_menu ? "menu" : tag?.target_page ? "page" : "url",
  );
  const options = kind === "menu" ? menus : pages;
  return (
    <>
      <label>
        Тип назначения
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="url">Внешняя HTTPS-ссылка</option>
          <option value="page">Цифровая страница DEO TAP</option>
          <option value="menu">Меню или магазин DEO TAP</option>
        </select>
      </label>
      {kind !== "page" && <input type="hidden" name="target_page" value="" />}
      {kind !== "menu" && <input type="hidden" name="target_menu" value="" />}
      {kind === "url" ? (
        <label>
          Назначение · HTTPS-ссылка
          <input
            name="target_url"
            type="url"
            pattern="https://.*"
            required
            maxLength={2048}
            defaultValue={tag?.target_url ?? ""}
            placeholder="https://example.com/menu"
          />
        </label>
      ) : (
        <>
          <input type="hidden" name="target_url" value="" />
          <label>
            {kind === "menu"
              ? "Опубликованное меню или магазин"
              : "Опубликованная страница"}
            <select
              key={kind}
              name={kind === "menu" ? "target_menu" : "target_page"}
              required
              defaultValue={
                (kind === "menu" ? tag?.target_menu : tag?.target_page) ?? ""
              }
            >
              <option value="">Выберите назначение</option>
              {options
                .filter((p) => p.published)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
            </select>
          </label>
          {!options.some((p) => p.published) && (
            <p className="helper">
              Сначала создайте и опубликуйте{" "}
              {kind === "menu"
                ? "меню или магазин в разделе «Меню и магазины»."
                : "страницу в разделе «Страницы»."}
            </p>
          )}
        </>
      )}
      <p className="helper">
        Назначение меняется без перезаписи NFC. QR остаётся прежним.
      </p>
    </>
  );
}
