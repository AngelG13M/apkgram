const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('path');

const config = getDefaultConfig(__dirname);

config.resolver = config.resolver || {};
const defaultResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'ws') {
    return {
      filePath: path.resolve(__dirname, 'src/shims/ws.js'),
      type: 'sourceFile',
    };
  }

  if (moduleName === 'stream') {
    return {
      filePath: require.resolve('stream-browserify'),
      type: 'sourceFile',
    };
  }

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }

  return context.resolveRequest(context, moduleName, platform);
};

config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  ws: path.resolve(__dirname, 'src/shims/ws.js'),
  stream: require.resolve('stream-browserify'),
};

module.exports = withNativeWind(config, { input: './global.css' });
