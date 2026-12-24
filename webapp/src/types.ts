export type Targets = { kcal: number; protein: number; fat: number; carbs: number; bmr?: number; tdee?: number };
export type Profile = {
  userId: string;
  name: string | null;
  sex: string;
  age: number;
  heightCm: number;
  weightKg: number;
  goal: string;
  activity: string;
  activityLevel?: string | null;
  programName?: string | null;
  baseWeights?: string | null;
  timezone: string;
  targets: Targets | null;
};

export type Billing = {
  isAdmin: boolean;
  hasSubscription: boolean;
  subscriptionUntil: string | null;
  trialUntil: string | null;
  trialUsed: number;
  trialLimit: number;
  dailyAiDate: string | null;
  dailyAiCount: number;
  dailyAiLimit: number;
} | null;

export type TodaySummary = {
  date: string;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  entries: number;
  targetKcal: number | null;
  targetProtein: number | null;
  targetFat: number | null;
  targetCarbs: number | null;
};

export type FoodEntry = {
  id: number | null;
  description: string;
  grams: number | null;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  created_at: string;
};

export type Metric = {
  id?: number;
  weightKg: number;
  waistCm: number | null;
  createdAt: string;
};

export type Workout = {
  exercise: string;
  weightKg: number;
  reps: number[];
  tonnage: number;
  createdAt: string;
};

export type Dashboard = {
  profile: Profile;
  billing: Billing;
  todaySummary: TodaySummary;
  todayFood: FoodEntry[];
  metrics: Metric[];
  workouts: Workout[];
};
