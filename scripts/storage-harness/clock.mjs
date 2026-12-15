// Geräteuhr verstellen (Prüfstand): DEV_CLOCK_MS = Abweichung in Millisekunden (auch negativ)
const off = Number(process.env.DEV_CLOCK_MS || 0);
if (off) {
  const R = Date;
  class D extends R {
    constructor(...a) {
      if (a.length === 0) super(R.now() + off);
      else super(...a);
    }
    static now() {
      return R.now() + off;
    }
  }
  globalThis.Date = D;
}
