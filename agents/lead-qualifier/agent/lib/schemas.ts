// Zod schemas shared by more than one tool.

import { z } from "zod";

export const leadFormSchema = z.object({
  name: z.string().describe("Full name from the form. Empty string if blank."),
  email: z.string().describe("Email address exactly as submitted."),
  company: z.string().describe("Company name from the form. Empty string if blank."),
  jobTitle: z.string().optional().describe("Job title from the form, if given."),
  message: z.string().describe("The free-text message, unchanged."),
});
