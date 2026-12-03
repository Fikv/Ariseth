import {
  LucideBookOpen,
  LucideBriefcase,
  LucideCar,
  LucideCode,
  LucideDumbbell,
  LucideFileText,
  LucideGraduationCap,
  LucideHeartPulse,
  LucideHouse,
  LucideLaptop,
  LucidePawPrint,
  LucidePlane,
  LucideShoppingCart,
  LucideTag,
  LucideUser,
  LucideUtensils,
  LucideWallet,
  LucideWrench,
  type LucideIconInput
} from '@lucide/angular';

/** Curated lucide icons usable for task categories (kebab-case name → icon). */
export const CATEGORY_ICONS: Readonly<Record<string, LucideIconInput>> = {
  laptop: LucideLaptop,
  code: LucideCode,
  briefcase: LucideBriefcase,
  house: LucideHouse,
  wrench: LucideWrench,
  'heart-pulse': LucideHeartPulse,
  dumbbell: LucideDumbbell,
  'shopping-cart': LucideShoppingCart,
  wallet: LucideWallet,
  'file-text': LucideFileText,
  'graduation-cap': LucideGraduationCap,
  'book-open': LucideBookOpen,
  user: LucideUser,
  utensils: LucideUtensils,
  car: LucideCar,
  plane: LucidePlane,
  'paw-print': LucidePawPrint,
  tag: LucideTag
};

export const CATEGORY_ICON_NAMES: readonly string[] = Object.keys(CATEGORY_ICONS);

export function categoryIcon(name: string | null | undefined): LucideIconInput {
  return (name && CATEGORY_ICONS[name]) || LucideTag;
}
