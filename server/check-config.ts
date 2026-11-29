import { validateProduction } from "./config";
import { Storage } from "./storage";

validateProduction();
console.log("Configuration is valid");
if (process.argv.includes("--storage")) {
  await new Storage().health();
  console.log("Storage is reachable");
}
