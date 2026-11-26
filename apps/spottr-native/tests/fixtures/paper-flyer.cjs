// Supply a light flyer from the preview's own origin, including real image decode.
module.exports = async function mockPaperFlyer({call, onCDPEvent}) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="312"><rect width="640" height="312" fill="#faf9fa"/><text x="26" y="64" fill="#25202b" font-family="sans-serif" font-size="44" font-weight="bold">Best Party</text><rect x="48" y="150" width="160" height="48" rx="10" fill="#eeeaf0"/></svg>';
  onCDPEvent(({method,params}) => {
    if (method === 'Fetch.requestPaused') {
      void call('Fetch.fulfillRequest', {requestId:params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'image/svg+xml'}],body:Buffer.from(svg).toString('base64')});
    }
  });
  await call('Fetch.enable', {patterns:[{urlPattern:'*/qa-paper-flyer.svg'}]});
};
