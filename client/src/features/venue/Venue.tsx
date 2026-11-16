import { useCallback, useState } from "react";
import {
  LayoutDashboard,
  Grid3x3,
  Users,
  BellRing,
  UtensilsCrossed,
  History as HistoryIcon,
  BarChart3,
} from "lucide-react";
import { venueFetch, type Setup } from "../../shared/venue";
import { ErrorBox, Skeleton, useLoad } from "./ui";
import { Overview } from "./Overview";
import { ZonesTables } from "./ZonesTables";
import { StaffPanel } from "./StaffPanel";
import { CallsPanel } from "./CallsPanel";
import { MenuPanel } from "./MenuPanel";
import { HistoryPanel } from "./HistoryPanel";
import { AnalyticsPanel } from "./AnalyticsPanel";
import "./venue.css";

export type VenueTab =
  "overview" | "tables" | "staff" | "calls" | "menu" | "history" | "analytics";
const tabs: [VenueTab, string, typeof Users][] = [
  ["overview", "Обзор", LayoutDashboard],
  ["tables", "Зоны и столы", Grid3x3],
  ["staff", "Сотрудники", Users],
  ["calls", "Обращения", BellRing],
  ["menu", "Меню", UtensilsCrossed],
  ["history", "История", HistoryIcon],
  ["analytics", "Аналитика", BarChart3],
];
export type SetupProps = {
  org: number;
  setup: Setup;
  onSetup: (next: Setup) => void;
  dark: boolean;
};

export function Venue({
  org,
  orgName,
  dark,
  onOpenMenus,
}: {
  org: number;
  orgName: string;
  dark: boolean;
  onOpenMenus: () => void;
}) {
  const [tab, setTab] = useState<VenueTab>("overview");
  // GET setup also initialises the venue (default call types) on first open.
  const setup = useLoad(() => venueFetch<Setup>(`venue/${org}/setup`), [org]);
  const onSetup = useCallback((next: Setup) => setup.setData(next), [setup]);
  const props = setup.data ? { org, setup: setup.data, onSetup, dark } : null;
  return (
    <div className={`ds venue-root${dark ? " venue-dark" : ""}`}>
      <div
        className="venue-tabs"
        role="tablist"
        aria-label={`Заведение «${orgName}»`}
      >
        {tabs.map(([id, title, Icon]) => (
          <button
            key={id}
            role="tab"
            id={`venue-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="venue-panel"
            onClick={() => setTab(id)}
          >
            <Icon size={16} aria-hidden="true" />
            {title}
          </button>
        ))}
      </div>
      <section
        id="venue-panel"
        role="tabpanel"
        aria-labelledby={`venue-tab-${tab}`}
        className="ds-stack"
      >
        {setup.error && !setup.data && (
          <ErrorBox error={setup.error} onRetry={setup.reload} />
        )}
        {!props && !setup.error && <Skeleton lines={4} />}
        {props && tab === "overview" && <Overview {...props} goTo={setTab} />}
        {props && tab === "tables" && <ZonesTables {...props} />}
        {props && tab === "staff" && <StaffPanel {...props} />}
        {props && tab === "calls" && <CallsPanel {...props} />}
        {props && tab === "menu" && (
          <MenuPanel {...props} onOpenMenus={onOpenMenus} />
        )}
        {props && tab === "history" && <HistoryPanel {...props} />}
        {props && tab === "analytics" && <AnalyticsPanel {...props} />}
      </section>
    </div>
  );
}
