/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#090B0A",
        card: "#121614",
        card2: "#171C19",
        line: "#232A26",
        lime: "#B4F82B",
        lime2: "#D7FF6A",
        muted: "#9AA39D",
        danger: "#FF6B6B"
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(180,248,43,0.15), 0 10px 30px rgba(0,0,0,0.35)"
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "Segoe UI", "sans-serif"]
      }
    },
  },
  plugins: [],
}
