const EMBERS = [
  { left: 4, size: 2, duration: 19, delay: -2, bottom: 6 },
  { left: 11, size: 3, duration: 24, delay: -9, bottom: 2 },
  { left: 18, size: 2, duration: 16, delay: -5, bottom: 12 },
  { left: 24, size: 4, duration: 27, delay: -14, bottom: 4 },
  { left: 31, size: 2, duration: 21, delay: -7, bottom: 9 },
  { left: 38, size: 3, duration: 18, delay: -12, bottom: 1 },
  { left: 44, size: 2, duration: 26, delay: -3, bottom: 14 },
  { left: 51, size: 4, duration: 23, delay: -17, bottom: 5 },
  { left: 58, size: 2, duration: 17, delay: -6, bottom: 10 },
  { left: 64, size: 3, duration: 25, delay: -11, bottom: 3 },
  { left: 71, size: 2, duration: 20, delay: -15, bottom: 8 },
  { left: 77, size: 4, duration: 28, delay: -4, bottom: 1 },
  { left: 83, size: 2, duration: 18, delay: -10, bottom: 13 },
  { left: 89, size: 3, duration: 22, delay: -8, bottom: 6 },
  { left: 95, size: 2, duration: 15, delay: -13, bottom: 11 },
];

/** Latar dekoratif: aurora ungu, pola asanoha, dan bara emas yang melayang. */
export function LandingBackground() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div className="absolute inset-0 bg-[#0b0614]" />
      <div className="absolute inset-0 asanoha-overlay opacity-[0.04]" />

      <div className="aurora-blob top-[-14%] left-[-12%] size-[44rem] bg-primary/25" />
      <div
        className="aurora-blob top-[18%] right-[-16%] size-[38rem] bg-[#4c1d95]/25"
        style={{ animationDelay: "-7s", animationDuration: "26s" }}
      />
      <div
        className="aurora-blob bottom-[-10%] left-[28%] size-[34rem] bg-gold/10"
        style={{ animationDelay: "-13s", animationDuration: "30s" }}
      />

      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_-18%,rgba(124,58,237,0.28),transparent_62%)]" />
      <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#0b0614] to-transparent" />

      <span className="absolute right-[4%] bottom-[6%] font-heading text-[16rem] leading-none text-gold/[0.025] select-none">
        組
      </span>

      <div className="absolute inset-0">
        {EMBERS.map((ember, index) => (
          <span
            key={index}
            className="ember"
            style={{
              left: `${ember.left}%`,
              bottom: `${ember.bottom}%`,
              width: ember.size,
              height: ember.size,
              animationDuration: `${ember.duration}s`,
              animationDelay: `${ember.delay}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
