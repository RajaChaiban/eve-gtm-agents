// Zod schemas shared by more than one tool.

import { z } from "zod";
import { AGENT_NAMES } from "./types.ts";

export const agentNameSchema = z.enum(AGENT_NAMES);
