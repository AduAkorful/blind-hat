import type { RoundView } from "@blind-hat/chain";
import type { OccasionWords } from "../../ui/words.ts";

/** What every round screen is given. */
export interface RoundProps {
  round: RoundView;
  words: OccasionWords;
  /** Reads the round again, after a step that changed it. */
  refresh: () => void;
  /** Unix seconds. */
  now: number;
}
