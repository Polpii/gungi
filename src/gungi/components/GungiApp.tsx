"use client";
import { useCallback, useRef, useState } from "react";
import { GungiGame } from "./GungiGame";
import { GungiRules } from "./GungiRules";
import { SettingsProvider } from "./settings";
import "../gungi.css";

export interface GungiAppProps {
  /** URL prefix of the static files (models/ and ort/), default "/gungi" */
  assetBase?: string;
  /** which tab opens first ("rules" = the Learn tab) */
  initialTab?: "play" | "rules";
  className?: string;
}

/** Gungi: play (friend / Meruem / classic bot) and learn the rules, in one card. */
export default function GungiApp({ assetBase = "/gungi", initialTab = "play", className = "" }: GungiAppProps) {
  const [tab, setTab] = useState(initialTab);
  const [step, setStep] = useState(0); // the guide step, kept when the Learn tab is left
  const [focus, setFocus] = useState<{ type: number; tier: number; id: number } | null>(null);
  const [inGame, setInGame] = useState(false);
  const [quick, setQuick] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const go = (t: "play" | "rules", scroll = true) => {
    setTab(t);
    if (!scroll) return;
    requestAnimationFrame(() => {
      const r = top.current?.getBoundingClientRect();
      if (r && r.top < 0) top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const openRules = (type?: number, tier?: number) => {
    if (type) { setFocus({ type, tier: tier ?? 1, id: Date.now() }); go("rules", false); }
    else { setFocus(null); go("rules"); }
  };
  const onGameState = useCallback((b: boolean) => setInGame(b), []);
  return (
    <SettingsProvider>
      <div ref={top} className={`gungi gq-app ${className}`}>
        <header className="gq-apphead">
          <div className="gq-brand">
            <span className="gq-seal" aria-hidden>軍</span>
            <div className="gq-brandtext">
              <h2>Gungi</h2>
              <span className="gq-brandsub">the Hunter × Hunter strategy game</span>
            </div>
          </div>
          <div className="gq-tabs" role="tablist" aria-label="Gungi">
            <button type="button" role="tab" aria-selected={tab === "play"} className={tab === "play" ? "gq-on" : ""} onClick={() => go("play")}>
              Play{inGame && tab !== "play" && <span className="gq-tabdot" aria-label="(game in progress)" />}
            </button>
            <button type="button" role="tab" aria-selected={tab === "rules"} className={tab === "rules" ? "gq-on" : ""} onClick={() => go("rules")}>Learn</button>
          </div>
        </header>
        <div role="tabpanel" hidden={tab !== "play"}>
          <GungiGame assetBase={assetBase} onOpenRules={openRules} quickStart={quick} onGameState={onGameState} />
        </div>
        {tab === "rules" && (
          <div role="tabpanel">
            <GungiRules onPlay={() => go("play")} step={step} onStep={setStep} focus={focus}
              onBackToGame={inGame ? () => go("play") : undefined} onPlayBeginner={() => { setQuick((q) => q + 1); go("play"); }} />
          </div>
        )}
      </div>
    </SettingsProvider>
  );
}
