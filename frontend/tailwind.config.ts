import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./hooks/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          navy: "#131921",
          slate: "#232F3E",
          amber: "#FF9900",
          amberDark: "#E47911",
          teal: "#007185",
        },
      },
    },
  },
  plugins: [],
};

export default config;
