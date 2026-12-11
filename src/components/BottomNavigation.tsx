import { CalendarDays, Home, MessageCircle, ClipboardList, UserRound } from "lucide-react";
import type { ScreenId } from "../app/types";

const items: { id: ScreenId; label: string; Icon: typeof Home }[] = [
  { id: "home", label: "Home", Icon: Home },
  { id: "requests", label: "Requests", Icon: ClipboardList },
  { id: "routines", label: "Routines", Icon: CalendarDays },
  { id: "inbox", label: "Inbox", Icon: MessageCircle },
  { id: "you", label: "You", Icon: UserRound },
];

export function BottomNavigation({ active, onChange, unread }: { active: ScreenId; onChange: (tab: ScreenId) => void; unread: number }) {
  return (
    <nav className="bottom-navigation" aria-label="Main navigation">
      {items.map(({ id, label, Icon }) => (
        <button key={id} type="button" className={active === id ? "bottom-nav-item active" : "bottom-nav-item"} onClick={() => onChange(id)} aria-current={active === id ? "page" : undefined}>
          <span className="nav-icon-wrap"><Icon size={20} strokeWidth={active === id ? 2.3 : 1.8} />{id === "inbox" && unread > 0 && <i />}</span>
          <span>{label}</span>
        </button>
      ))}
    </nav>
  );
}
