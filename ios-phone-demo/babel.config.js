module.exports = api => {
  const ios = api.caller(caller => caller?.platform === 'ios');
  return {
    presets: [require.resolve('expo/internal/babel-preset')],
    ...(ios && { overrides: [{ test: /(?:[\\/]src[\\/].*|[\\/]App)\.tsx?$/, exclude: /[\\/]node_modules[\\/]/, plugins: [require.resolve('./plugins/iosEnglish.cjs')] }] }),
  };
};
