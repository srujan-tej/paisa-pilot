/**
 * Starter category tree. Mirrored in supabase/migrations (seed_starter_categories) —
 * regenerate with `node scripts/gen-category-sql.mjs` if you change it.
 */
export interface StarterCategory {
  name: string;
  icon: string;
  color: string;
  type: 'expense' | 'income';
  children: string[];
}

export const STARTER_CATEGORIES: StarterCategory[] = [
  { name: 'Food and Dining', icon: 'utensils', color: '#e07a3f', type: 'expense', children: ['Eating Out', 'Restaurants', 'Online Food Orders', 'Chicken', 'Eggs', 'Groceries', 'Fruits', 'Vegetables', 'Coffee', 'Tea', 'Snacks', 'Beverages', 'Other Food'] },
  { name: 'Transport', icon: 'car', color: '#3b82c4', type: 'expense', children: ['Fuel', 'Public Transport', 'Cab / Auto', 'Vehicle Maintenance', 'Parking', 'Tolls', 'Other Transport'] },
  { name: 'Shopping', icon: 'shopping-bag', color: '#b4569e', type: 'expense', children: ['Clothes', 'Shoes', 'Accessories', 'Electronics', 'Personal Shopping', 'Other Shopping'] },
  { name: 'Health and Fitness', icon: 'heart-pulse', color: '#d6455d', type: 'expense', children: ['Gym Membership', 'Supplements', 'Medicines', 'Medical Expenses', 'Sports Equipment', 'Fitness Activities'] },
  { name: 'Home and Household', icon: 'house', color: '#7a8b3c', type: 'expense', children: ['Rent', 'Electricity', 'Internet', 'Household Groceries', 'Repairs', 'Household Supplies'] },
  { name: 'Entertainment', icon: 'clapperboard', color: '#7c5cc4', type: 'expense', children: ['Movies', 'Events', 'Games', 'Outings', 'Subscriptions'] },
  { name: 'Personal', icon: 'sparkles', color: '#c48a2c', type: 'expense', children: ['Grooming', 'Personal Care', 'Haircut', 'Skincare', 'Gifts'] },
  { name: 'Travel', icon: 'plane', color: '#2a9d8f', type: 'expense', children: ['Accommodation', 'Flights', 'Trains', 'Food During Travel', 'Activities', 'Other Travel'] },
  { name: 'Education and Career', icon: 'graduation-cap', color: '#4f6bd8', type: 'expense', children: ['Courses', 'Books', 'Software', 'Professional Expenses', 'Certifications'] },
  { name: 'Financial', icon: 'landmark', color: '#5b6573', type: 'expense', children: ['Investments', 'Insurance', 'Loan Payments', 'Bank Charges', 'Taxes', 'Other Financial Expenses'] },
  { name: 'Other', icon: 'circle-ellipsis', color: '#8b8f98', type: 'expense', children: ['Miscellaneous', 'Uncategorised'] },
  { name: 'Income', icon: 'wallet', color: '#2f9e6b', type: 'income', children: ['Salary', 'Freelance', 'Business', 'Interest', 'Dividends', 'Gifts Received', 'Cashback', 'Other Income'] },
];

/** Icon choices offered in the category editor (lucide names). */
export const CATEGORY_ICONS = [
  'utensils', 'coffee', 'pizza', 'apple', 'egg', 'drumstick', 'shopping-cart', 'car', 'fuel', 'bus', 'train-front', 'bike',
  'shopping-bag', 'shirt', 'footprints', 'watch', 'smartphone', 'laptop', 'heart-pulse', 'pill', 'dumbbell', 'house',
  'zap', 'wifi', 'wrench', 'clapperboard', 'ticket', 'gamepad-2', 'music', 'tv', 'sparkles', 'scissors', 'gift', 'plane',
  'hotel', 'map', 'graduation-cap', 'book-open', 'briefcase', 'landmark', 'shield', 'receipt', 'piggy-bank', 'wallet',
  'banknote', 'circle-ellipsis', 'tag', 'baby', 'paw-print', 'beer', 'cigarette', 'flower-2', 'church', 'hand-heart',
];

export const CATEGORY_COLORS = [
  '#e07a3f', '#d6455d', '#b4569e', '#7c5cc4', '#4f6bd8', '#3b82c4', '#2a9d8f', '#2f9e6b', '#7a8b3c', '#c48a2c', '#5b6573', '#8b8f98',
];
