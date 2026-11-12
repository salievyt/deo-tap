import { useState } from "react";
import type { WorkspaceModule } from "../../shared/api";

export const moduleLabels: Record<WorkspaceModule, string> = {
  menu: "QR-меню для гостей",
  store: "Витрина с заказами в WhatsApp",
  page: "Страница бизнеса",
};

export const workspaceModules = Object.keys(moduleLabels) as WorkspaceModule[];

const businessTypes = {
  cafe: { label: "Кафе или кофейня", goal: "menu" },
  retail: { label: "Розничный магазин", goal: "store" },
  services: { label: "Салон или услуги", goal: "page" },
  other: { label: "Другой бизнес", goal: "page" },
} as const;

export function WorkspaceSetup() {
  const [business, setBusiness] = useState<keyof typeof businessTypes>("cafe");
  const [goal, setGoal] = useState<WorkspaceModule>("menu");

  return (
    <>
      <label>
        Какой у вас бизнес?
        <select
          name="business_type"
          value={business}
          onChange={(event) => {
            const next = event.target.value as keyof typeof businessTypes;
            setBusiness(next);
            setGoal(businessTypes[next].goal);
          }}
        >
          {Object.entries(businessTypes).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Что хотите запустить сначала?
        <select
          name="goal"
          value={goal}
          onChange={(event) => setGoal(event.target.value as WorkspaceModule)}
        >
          {workspaceModules.map((module) => (
            <option key={module} value={module}>
              {moduleLabels[module]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Название организации
        <input name="name" required maxLength={200} />
      </label>
    </>
  );
}
