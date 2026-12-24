export type Profile = {
  sex: "male" | "female"; age: number; heightCm: number; weightKg: number;
  goal: "cut" | "recomp" | "bulk"; activity: "low" | "light" | "moderate" | "high";
};

const activityFactor = { low: 1.2, light: 1.375, moderate: 1.55, high: 1.725 } as const;

export function calculateTargets(p: Profile) {
  if (p.age < 14 || p.age > 100 || p.heightCm < 100 || p.heightCm > 250 ||
      p.weightKg < 30 || p.weightKg > 350) throw new Error("Проверь возраст, рост и вес.");
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === "male" ? 5 : -161);
  const tdee = bmr * activityFactor[p.activity];
  const multiplier = p.goal === "cut" ? 0.85 : p.goal === "bulk" ? 1.08 : 1;
  const kcal = Math.round(tdee * multiplier);
  const protein = Math.round(p.weightKg * (p.goal === "cut" ? 2 : 1.8));
  const fat = Math.round(p.weightKg * 0.8);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, fat, carbs, bmr: Math.round(bmr), tdee: Math.round(tdee) };
}
