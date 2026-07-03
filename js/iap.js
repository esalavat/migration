// In-app purchase surface.
//
// The web build has no store, so `available` stays false and the shop shows a
// teaser instead. When packaged with Capacitor for iOS/Android, wire a billing
// plugin (e.g. RevenueCat's @revenuecat/purchases-capacitor, or
// @capacitor-community/in-app-purchases) inside init()/purchase() below —
// the game UI already calls this interface and needs no other changes.
//
// Product ideas (configure these in App Store Connect / Play Console):
//   feathers_small  — consumable, grants 500 feathers
//   feathers_big    — consumable, grants 3000 feathers
//   golden_feather  — non-consumable, permanently doubles feathers earned
//                     (set save.golden = true after purchase/restore)

export const IAP = {
  available: false,

  products: [
    { id: 'feathers_small', title: 'Handful of Feathers', desc: '500 feathers',  price: '$0.99' },
    { id: 'feathers_big',   title: 'Bag of Feathers',     desc: '3000 feathers', price: '$3.99' },
    { id: 'golden_feather', title: 'Golden Feather',      desc: '2× feathers from every flight, forever', price: '$4.99' },
  ],

  async init() {
    // Detect native container and initialize billing here.
    // if (window.Capacitor?.isNativePlatform()) { ...; this.available = true; }
  },

  async purchase(productId) {
    throw new Error(`Store not available in web build (requested: ${productId})`);
  },

  async restore() {},
};
