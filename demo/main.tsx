import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import GungiApp from "../src/gungi/components/GungiApp";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <GungiApp assetBase="/gungi" />
  </StrictMode>,
);
