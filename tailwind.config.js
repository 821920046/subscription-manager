/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/templates/**/*.ts', './src/styles/**/*.css'],
  theme: {
    extend: {},
  },
  corePlugins: {
    preflight: true,
  },
  plugins: [],
};
