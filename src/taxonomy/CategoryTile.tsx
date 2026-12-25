import {
  ArrowLeftRight, BookOpen, Bot, Bus, Coffee, Coins, Cookie, Gift, House, Moon, Mountain, PenLine, Pill, Percent, Shirt,
  ShoppingBasket, Smartphone, Sparkles, Sun, Sunrise, Tag, Ticket, Utensils, Wallet, type LucideIcon,
} from "lucide-react";

// People scan a ledger by color and shape long before they read it, so every
// category keeps one glyph and one hue wherever it shows up.
const LOOKS: Record<string, { icon: LucideIcon; hue: number }> = {
  早餐: { icon: Sunrise, hue: 38 },
  午餐: { icon: Sun, hue: 28 },
  晚餐: { icon: Moon, hue: 16 },
  飲食: { icon: Utensils, hue: 24 },
  飲料: { icon: Coffee, hue: 175 },
  點心: { icon: Cookie, hue: 340 },
  日用: { icon: ShoppingBasket, hue: 150 },
  居家: { icon: House, hue: 205 },
  清潔: { icon: Sparkles, hue: 195 },
  交通: { icon: Bus, hue: 215 },
  電子: { icon: Smartphone, hue: 235 },
  服飾: { icon: Shirt, hue: 310 },
  學習: { icon: BookOpen, hue: 255 },
  文具: { icon: PenLine, hue: 265 },
  醫藥: { icon: Pill, hue: 355 },
  娛樂: { icon: Ticket, hue: 285 },
  登山: { icon: Mountain, hue: 130 },
  禮物: { icon: Gift, hue: 330 },
  AI: { icon: Bot, hue: 245 },
  手續費: { icon: Percent, hue: 220 },
  其他: { icon: Tag, hue: 45 },
  薪資: { icon: Wallet, hue: 155 },
};

// A category the user made keeps the hue its name maps to.
function hueFor(name: string): number {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;
  return hash;
}

export function categoryHue(category: string): number {
  return LOOKS[category]?.hue ?? hueFor(category);
}

export function CategoryTile({ category, kind, size = 40 }: Readonly<{ category: string; kind?: string; size?: number }>) {
  const fallback = kind === "income" || kind === "fund-addition" ? { icon: Coins, hue: 155 } : { icon: Tag, hue: hueFor(category) };
  const { icon: Icon, hue } = kind === "transfer" ? { icon: ArrowLeftRight, hue: 210 } : LOOKS[category] ?? fallback;
  return (
    <span className="category-tile" aria-hidden="true" style={{ "--tile-hue": hue, width: size, height: size } as React.CSSProperties}>
      <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  );
}
