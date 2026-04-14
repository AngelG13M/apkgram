// React Native already provides a global WebSocket implementation.
// This shim prevents Metro from loading the Node.js ws package.

const RNWebSocket = global.WebSocket;

if (!RNWebSocket) {
  throw new Error('WebSocket global no esta disponible en React Native');
}

module.exports = RNWebSocket;
module.exports.WebSocket = RNWebSocket;
module.exports.default = RNWebSocket;
