/** Built-in text for the information pages. A page saved in Admin → Pages replaces the one here. */
export interface PageText {
  slug: "about" | "contact" | "privacy-policy" | "terms" | "dmca";
  title: string;
  description: string;
  updated: string;
  body: string;
}

const REPO_ISSUES = "https://github.com/blizzardverse/blizzard-verse/issues";

/** `accounts`: players can sign in here, so these pages say what that means for their data. */
export function pageTexts(o: { brand: string; email: string | null; count: number; accounts: boolean }): PageText[] {
  const reach = o.email ? `Write to [${o.email}](mailto:${o.email}).` : `Open an issue on our [public tracker](${REPO_ISSUES}). You need a free GitHub account, and your message is visible to everyone, so please leave out private details.`;
  return [
    {
      slug: "about",
      title: "About",
      description: `${o.brand} is a shelf of small worlds: ${o.count} free browser games that open in seconds on a phone or a computer.`,
      updated: "2026-12-23",
      body: `${o.brand} is a shelf of small worlds. Pick one up, give it a shake, and you are inside it a few seconds later. There is nothing to install, and you need no account.

## Made here, not collected

Every game on the front shelf was built for this site, on one shared engine. That is why they load quickly after the first one, look like they belong together, and all have the same settings in the same place.

## They run on the phone you have

Each game comes in three levels. **Low** keeps older phones smooth, **Medium** adds shadows and reflections, and **High** switches on everything. Leave it on **Auto** and the game watches its own frame rate and picks for you. You can change it at any time, even in the middle of a run.

## Your progress stays with you

High scores, unlocked characters and saved games are kept in your own browser. Clear your browser data and they are gone, so do that with care.${o.accounts ? " If you would rather have them on every device, [make an account](/account). A name and a password are enough." : ""}

## How it stays free

Ads pay for the site. We keep them away from the play area, we never start one in the middle of a run, and an ad that gives you an extra life only plays when you ask for it.

## Meet Pip

The penguin in the red scarf is Pip. You will see him sledding, hopping, stacking and sweeping ice across the shelf. He does not take breaks.`,
    },
    {
      slug: "contact",
      title: "Contact",
      description: `How to reach the people behind ${o.brand}.`,
      updated: "2026-12-23",
      body: `Found a bug, got stuck on a loading screen, or have an idea for a game? We would like to hear it.

${reach}

## When something is broken

These details help us find the problem faster:

- The name of the game and the graphics level you used
- Your phone or computer, and your browser
- What you did just before it went wrong

## Copyright

If you believe something here infringes your work, follow the steps on the [copyright page](/dmca).`,
    },
    {
      slug: "privacy-policy",
      title: "Privacy policy",
      description: `What ${o.brand} stores, what Google's ads may use, and how to change your mind.`,
      updated: "2026-12-25",
      body: `This page explains what happens to your data when you play on ${o.brand}. The short version: you can play everything without an account, and ${o.accounts ? "unless you make one, " : ""}what the site remembers about you stays in your browser.

## What stays in your browser

The site saves a few things in your browser's local storage so it can pick up where you left off:

- Games on your shelf and the ones you played recently
- High scores, achievements and saved progress
- Your settings, such as sound, graphics level and reduced motion
- Your answer to the privacy question about ads

We cannot read any of this. You can erase it on [My shelf](/my) or by clearing your browser data.${o.accounts ? `

## If you make an account

An account lets your saved games follow you from one device to another. You only make one if you want to. It holds:

- The player name you chose. Please don't use your full real name
- Scrambled copies of your password and of your recovery code. We can check them, but we can't read them
- The saved progress of the games you play while signed in, and when it was saved
- The days you made the account and last used it

A cookie keeps you signed in. It ends when you sign out, or after about six months without a visit. We don't ask for your email address, we don't show your account to other players, and we don't use it for ads.

You can delete the account with everything in it on [your account page](/account) at any time. An account nobody has opened for two years is deleted by itself.` : ""}

## What our server sees

Like every website, our hosting provider processes your IP address and basic request details to deliver pages and to protect the site from abuse.

When leaderboards, ratings or play statistics are switched on, the server also stores:

- A random player number in a first-party cookie. We keep only a scrambled copy of it. It stops people from rating twice or flooding a leaderboard
- Scores, ratings, comments and the nickname you choose to send
- Counts of plays and searches, if you agreed to them. Single events are deleted after a set time and only daily totals remain

## Ads and cookies

Ads on this site are provided by Google AdSense. When ads are switched on:

- Third-party vendors, including Google, use cookies to serve ads based on your earlier visits to this site or other sites
- Google's use of advertising cookies enables it and its partners to serve ads to you based on those visits
- You can turn off personalised ads in [Google's Ads Settings](https://www.google.com/settings/ads), or opt out of many vendors at [aboutads.info](https://www.aboutads.info/choices/)
- Google explains how it uses this data on its page about [partner sites and apps](https://policies.google.com/technologies/partner-sites)

Before any ad loads we ask whether ads may be matched to you. If you choose general ads, we ask Google not to personalise them. You can change your answer on [My shelf](/my).

## Children

The games are suitable for all ages, but the site is not directed at children under 13 and we do not knowingly collect their personal data. A parent who thinks a child has sent us personal details can ask us to delete them.

## Your choices

Depending on where you live, you may have the right to see, correct or delete personal data we hold about you, or to object to its use. ${reach}

## Changes

If this page changes in a way that matters, the date at the top changes with it.`,
    },
    {
      slug: "terms",
      title: "Terms of use",
      description: `The rules for playing on ${o.brand}, in plain language.`,
      updated: "2026-12-23",
      body: `By using ${o.brand} you agree to these terms. They are short on purpose.

## Playing

The games are free and meant for personal enjoyment. Please do not copy the site or the games, sell access to them, or try to break them for others.

## Scores and comments

If you send a score, nickname or comment, keep it honest and decent. We may remove entries that are offensive, misleading or clearly produced by a script, and we may switch leaderboards off for a while to clean them up.

${o.accounts ? `## Your account

One person, one account. Keep your password and your recovery code to yourself, and pick a name that is fit for everyone's eyes. We may delete accounts that are used to harm the site or other players.

` : ""}## Ads

Ads keep the site free. Do not click on ads just to support us, and do not use tools that click them for you. Google forbids both.

## No guarantees

We work hard to keep everything running, but the site is offered as it is. Games can change, saved progress can be lost, and the site may be unavailable at times. As far as the law allows, we are not liable for losses that follow from using it.

## Changes

We may update these terms. The version on this page is the one that counts.`,
    },
    {
      slug: "dmca",
      title: "Copyright",
      description: `How to report content on ${o.brand} that you believe infringes your copyright.`,
      updated: "2026-12-23",
      body: `We respect other people's work and expect the same from everyone who uses this site.

## Report an infringement

If you believe something here copies your work without permission, send us a notice with:

1. The work you believe has been copied
2. The address of the page or game on this site
3. Your name and a way to reach you
4. A statement that you believe in good faith that the use is not authorised by the owner, an agent or the law
5. A statement, under penalty of perjury, that your notice is accurate and that you own the work or may act for its owner
6. Your physical or electronic signature

${reach}

We look into every complete notice and remove content that infringes.

## Work by others

The games use open-licensed 3D models, fonts and code. Their authors and licences are listed in the [notices file](https://github.com/blizzardverse/blizzard-verse/blob/main/THIRD_PARTY_NOTICES.md) of our public repository.`,
    },
  ];
}
