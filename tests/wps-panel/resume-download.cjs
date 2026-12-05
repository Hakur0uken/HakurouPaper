// Serve only missing packages already registered by WPS. Never request a new installation.
process.argv[2]="--resume";
require("./setup.cjs").main().catch(e=>{console.error(e.message);process.exitCode=1});
