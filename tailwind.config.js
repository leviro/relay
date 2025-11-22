/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/views/**/*.ejs',
    './src/public/**/*.js',
  ],
  theme: {
    extend: {},
  },
  plugins: [
    require('daisyui'),
  ],
  daisyui: {
    themes: ['light', 'dark'],
  },
};
