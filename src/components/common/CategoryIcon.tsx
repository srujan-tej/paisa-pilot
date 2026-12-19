import {
  Apple, Baby, Banknote, Beer, Bike, BookOpen, Briefcase, Bus, Car, Church, Cigarette, CircleEllipsis, Clapperboard, Coffee,
  Drumstick, Dumbbell, Egg, Flower2, Footprints, Fuel, Gamepad2, Gift, GraduationCap, HandHeart, HeartPulse, Hotel, House,
  Landmark, Laptop, Map as MapIcon, Music, PawPrint, PiggyBank, Pill, Pizza, Plane, Receipt, Scissors, Shield, Shirt, ShoppingBag,
  ShoppingCart, Smartphone, Sparkles, Tag, Ticket, TrainFront, Tv, Utensils, Wallet, Watch, Wifi, Wrench, Zap, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/utils/cn';

export const ICONS: Record<string, LucideIcon> = {
  utensils: Utensils, coffee: Coffee, pizza: Pizza, apple: Apple, egg: Egg, drumstick: Drumstick, 'shopping-cart': ShoppingCart,
  car: Car, fuel: Fuel, bus: Bus, 'train-front': TrainFront, bike: Bike, 'shopping-bag': ShoppingBag, shirt: Shirt,
  footprints: Footprints, watch: Watch, smartphone: Smartphone, laptop: Laptop, 'heart-pulse': HeartPulse, pill: Pill,
  dumbbell: Dumbbell, house: House, zap: Zap, wifi: Wifi, wrench: Wrench, clapperboard: Clapperboard, ticket: Ticket,
  'gamepad-2': Gamepad2, music: Music, tv: Tv, sparkles: Sparkles, scissors: Scissors, gift: Gift, plane: Plane, hotel: Hotel,
  map: MapIcon, 'graduation-cap': GraduationCap, 'book-open': BookOpen, briefcase: Briefcase, landmark: Landmark, shield: Shield,
  receipt: Receipt, 'piggy-bank': PiggyBank, wallet: Wallet, banknote: Banknote, 'circle-ellipsis': CircleEllipsis, tag: Tag,
  baby: Baby, 'paw-print': PawPrint, beer: Beer, cigarette: Cigarette, 'flower-2': Flower2, church: Church, 'hand-heart': HandHeart,
};

export function CategoryIcon({ icon, color, size = 'md', className }: { icon?: string | null; color?: string | null; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const Icon = (icon && ICONS[icon]) || Tag;
  const box = { sm: 'h-7 w-7 rounded-lg [&_svg]:size-3.5', md: 'h-9 w-9 rounded-xl [&_svg]:size-4', lg: 'h-11 w-11 rounded-2xl [&_svg]:size-5' }[size];
  const c = color || '#8b8f98';
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center', box, className)} style={{ backgroundColor: `${c}1f`, color: c }}>
      <Icon />
    </span>
  );
}
