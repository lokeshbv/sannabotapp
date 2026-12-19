module.exports = {
  preset: 'react-native',
  setupFiles: ['<rootDir>/jest.setup.js'],
  // NativeWind ships JSX/TSX in node_modules; the RN preset's default ignore
  // pattern does not transform it, which breaks the App smoke test.
  // Several native-module packages ship untranspiled TypeScript/JSX, so let
  // the RN babel transformer handle everything under node_modules.
  transformIgnorePatterns: [],
};
