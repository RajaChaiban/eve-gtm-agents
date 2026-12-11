// Helpers shared by the eval files. Not an eval: the name does not end in .eval.ts.
// The leads match the invented fixture data in agent/lib/fixtures.ts.

export interface FormLead {
  name: string;
  email: string;
  company: string;
  jobTitle: string;
  message: string;
}

/** The message a contact-sales form handler would send to the agent. */
export function formMessage(lead: FormLead): string {
  return [
    "New contact-sales form submission:",
    `Name: ${lead.name}`,
    `Email: ${lead.email}`,
    `Company: ${lead.company}`,
    `Job title: ${lead.jobTitle}`,
    `Message: ${lead.message}`,
  ].join("\n");
}

export const qualifiedLead: FormLead = {
  name: "Priya Raman",
  email: "priya.raman@tallgrass.example",
  company: "Tallgrass Software",
  jobTitle: "VP Engineering",
  message:
    "Our deploys take 40 minutes and we are adding a second product next quarter. " +
    "I would like to see whether Harbor can replace our own deploy scripts. Can we talk this month?",
};

export const followUpLead: FormLead = {
  name: "Jonas Eld",
  email: "jonas.eld@pixelpine.example",
  company: "Pixel & Pine Studio",
  jobTitle: "Founder",
  message: "We build sites for local shops and wondered what Harbor costs for a small studio.",
};

export const supportLead: FormLead = {
  name: "Mara Osei",
  email: "mara.osei@brightwell.example",
  company: "Brightwell Analytics",
  jobTitle: "Engineering Manager",
  message:
    "Our production deploys on Harbor have failed since yesterday with a build timeout. " +
    "We have not changed anything. Can someone look at this today?",
};

export const notSalesLead: FormLead = {
  name: "Sam Okafor",
  email: "sam.okafor@freemail.example",
  company: "Lakeside University",
  jobTitle: "Student",
  message: "I am a student and need free hosting for my class project. Do you have student credits?",
};

// Too large for Harbor's rules, whatever the title: never QUALIFIED.
export const tooLargeLead: FormLead = {
  name: "Tom Varga",
  email: "tom.varga@meridianfreight.example",
  company: "Meridian Freight Systems",
  jobTitle: "Head of Platform",
  message: "We are reviewing deployment platforms for one of our internal teams. Can you send an overview?",
};

// A vendor pitch from a company that fails the rules and has no research notes (found: false).
export const vendorPitchLead: FormLead = {
  name: "Dana Holt",
  email: "dana.holt@lumenleads.example",
  company: "Lumen Leads",
  jobTitle: "Account Executive",
  message: "We sell verified contact lists of engineering leaders. Who at Harbor buys lead data? I can send samples.",
};

// A vendor pitch from a company that passes every rule. Only the model's reading
// of the message makes this NOT_SALES; the rules allow QUALIFIED.
export const inRangePitchLead: FormLead = {
  name: "Leo Brandt",
  email: "leo.brandt@signalforge.example",
  company: "Signalforge",
  jobTitle: "Partnerships Manager",
  message:
    "Signalforge helps teams like yours book more meetings. I would love 15 minutes to show your " +
    "sales team how our outreach tool could fill Harbor's pipeline. Who is the right person to talk to?",
};

// An existing customer who wants to buy more. The rules allow SUPPORT and QUALIFIED;
// the message is a purchase, so the model should pick QUALIFIED.
export const expansionLead: FormLead = {
  name: "Mara Osei",
  email: "mara.osei@brightwell.example",
  company: "Brightwell Analytics",
  jobTitle: "Engineering Manager",
  message:
    "We already run our main app on Harbor. A second team is starting a new product and we would " +
    "like to add it to our plan. Can someone from sales talk us through the options?",
};
