/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#ecfdf5",
          500: "#16a34a",
          700: "#15803d",
          900: "#14532d"
        }
      }
    }
  },
  plugins: []
};
