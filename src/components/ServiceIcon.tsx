import {
  Trash2, Droplets, ShoppingBasket, Flame, Shirt, Sparkles,
  Wrench, Zap, Package, Truck, type LucideIcon,
} from "lucide-react";
import type { Service } from "../app/types";

const icons: Record<string, LucideIcon> = {
  trash: Trash2,
  droplets: Droplets,
  "shopping-basket": ShoppingBasket,
  flame: Flame,
  shirt: Shirt,
  sparkles: Sparkles,
  wrench: Wrench,
  zap: Zap,
  package: Package,
  truck: Truck,
};

export function ServiceIcon({ service, size = "medium" }: { service: Service; size?: "small" | "medium" | "large" }) {
  const Icon = icons[service.icon] ?? ShoppingBasket;
  return <span className={`service-icon-box tint-${service.tint} service-icon-${size}`}><Icon size={size === "small" ? 16 : size === "large" ? 24 : 20} strokeWidth={1.9} /></span>;
}
