// Saves one day of ranked item samples. The picker reads the files and does not call out.
import { dailyBuilds, refreshStaleItemSamples } from "../data/item_sample.js";

const result = await refreshStaleItemSamples(dailyBuilds());
console.log(
  `item samples: ${result.skipped} already saved, ${result.fetched} fetched, ${result.failed} failed`
);
if (result.failed > 0) process.exitCode = 1;
