import { Suspense } from "react";
import { SeatsExperience } from "@/components/SeatsExperience";

export default function SeatsPage() {
  return (
    <Suspense
      fallback={
        <div className="pt-12 text-[17px] text-[var(--mute)]">
          Loading seat map...
        </div>
      }
    >
      <SeatsExperience />
    </Suspense>
  );
}
