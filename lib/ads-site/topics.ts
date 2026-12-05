import type { InterestTopic } from "@/lib/ads-platform/interests";

import { AD_TOPIC_SLUGS, type AdTopicSlug } from "./topic-slugs";

/**
 * The words of ad.frenzsave.com's keyword pages (the slugs: ./topic-slugs.ts). Each page answers ONE search — its
 * keyword sits in its title, description, heading and body — with its own reasons, tips and questions, plus the live
 * prices and placements (lib/ads-site/data.ts) that every page reads at build. Nothing here is a statistic: the
 * audience is never sized per country or topic, because that number is not measured.
 *
 * What the pages may promise is what the platform does:
 *   · location targeting by country, region or city, up to 20 places, and it fails closed — a visitor whose place is
 *     unknown never counts against a targeted campaign (lib/ads-platform/targeting.ts);
 *   · interest matching — an ad's headline, description, brand and link are read for topics, and people who save that
 *     kind of video see it more often (lib/ads-platform/interests.ts);
 *   · the placements in the live catalog, billed by days or by views (CPM), self-serve or managed.
 */

export type TopicGroup = "location" | "interest" | "format" | "goal";

export interface AdTopic {
  slug: AdTopicSlug;
  group: TopicGroup;
  /** the search the page answers */
  keyword: string;
  /** <title> (the layout adds " · Frenzsave Ads") */
  title: string;
  description: string;
  h1: string;
  lead: string;
  /** why Frenzsave fits this search — two short paragraphs */
  why: [string, string];
  /** three tips for this kind of ad */
  tips: [string, string, string];
  faq: { q: string; a: string }[];
  /** location pages: the country codes to add in the campaign wizard */
  countries?: string[];
  /** interest pages: the topic the matching reads */
  interest?: InterestTopic;
}

export const TOPIC_GROUPS: Record<TopicGroup, { title: string; lead: string }> = {
  location: { title: "Where your ad shows", lead: "Show your ad everywhere, or only in the countries, regions and cities you choose." },
  interest: { title: "Who it reaches", lead: "Ads whose words match what people save are shown to them more often." },
  format: { title: "The ad itself", lead: "Banners, full-screen moments and video, in the placements open today." },
  goal: { title: "What you want from it", lead: "Pricing, buying and support that fit the size of your business." },
};

const loc = (
  slug: AdTopicSlug,
  place: string,
  countries: string[],
  extra: { lead: string; why2: string; tips: [string, string, string]; faq: { q: string; a: string }[] },
): AdTopic => ({
  slug,
  group: "location",
  keyword: `advertise in ${place}`,
  title: `Advertise in ${place} — online ads that only show there`,
  description: `Run online video and banner ads in ${place} on Frenzsave. Target ${place} by country, region or city, pay by days or by views, and launch in minutes.`,
  h1: `Advertise in ${place}`,
  lead: extra.lead,
  why: [
    `Add ${place} as a target when you create the campaign and your ad is shown only to visitors whose location is in ${place}. A visitor whose location can't be confirmed never sees a targeted ad, so you don't pay for views outside the place you chose.`,
    extra.why2,
  ],
  tips: extra.tips,
  faq: extra.faq,
  countries,
});

export const AD_TOPICS: readonly AdTopic[] = [
  /* ── where your ad shows ─────────────────────────────────────────────────────────────────────────────────── */
  loc("advertise-in-nigeria", "Nigeria", ["NG"], {
    lead: "Put your brand in front of people in Nigeria while they save and watch videos — from all of Nigeria down to Lagos, Abuja or Port Harcourt.",
    why2: "Prices are in US dollars, and you pay on our payment partner's secure checkout. A shop in Lagos and a brand selling nationwide use the same self-serve tool; narrow the target to a state or a city when your customers are local.",
    tips: ["Write for the city you target: a Lekki store and an Abuja delivery service need different headlines.", "Show the price or the offer in the first frame — people scroll fast.", "Link to a page that loads quickly on mobile data."],
    faq: [
      { q: "Can I target only Lagos?", a: "Yes. Add Nigeria and narrow it to the Lagos region or a city. You can add up to 20 places in one campaign." },
      { q: "Do I need a Nigerian company to advertise?", a: "No. Any business can advertise as long as the ad and its link follow the Frenzsave Advertising Rules." },
    ],
  }),
  loc("advertise-in-ghana", "Ghana", ["GH"], {
    lead: "Reach people in Ghana with video and banner ads on Frenzsave — the whole country, or just Accra or Kumasi.",
    why2: "A campaign can mix Ghana with neighbouring countries in one booking, so a West African launch doesn't need a separate campaign for each market.",
    tips: ["Mention delivery areas or store locations in the ad text.", "Use a short video that makes sense with the sound off.", "Keep one offer per ad, and say it plainly."],
    faq: [
      { q: "Can one campaign cover Ghana and Nigeria?", a: "Yes. Add both countries to the same campaign; the ad shows to visitors located in either." },
      { q: "How do I pay?", a: "Prices are in US dollars and you pay on our payment partner's secure checkout after previewing the ad." },
    ],
  }),
  loc("advertise-in-kenya", "Kenya", ["KE"], {
    lead: "Advertise to people in Kenya on Frenzsave, from countrywide brand campaigns to ads that show only in Nairobi or Mombasa.",
    why2: "You can add other East African countries to the same campaign, so you test one message in several markets and keep the results in one dashboard.",
    tips: ["Lead with the benefit, not the brand name.", "Use local words and places your customers recognise.", "Test two headlines in separate short campaigns before committing a big budget."],
    faq: [
      { q: "Can I target Nairobi only?", a: "Yes. Add Kenya and narrow it to Nairobi. Visitors elsewhere, and visitors whose location is unknown, won't see the ad." },
      { q: "Can I run video ads in Kenya?", a: "Yes. Upload MP4 or MOV; it is converted to play on every device." },
    ],
  }),
  loc("advertise-in-south-africa", "South Africa", ["ZA"], {
    lead: "Online ads for South Africa — nationwide, or only in Johannesburg, Cape Town, Durban or the province you sell in.",
    why2: "Narrow targeting suits businesses that deliver or serve in one province; brands can show everywhere in South Africa with the same ad.",
    tips: ["Put the province or city in the headline when the offer is local.", "Use a clear call to action: Shop, Book, Order or Visit.", "Keep text away from the edges — images are fitted, never cropped."],
    faq: [
      { q: "Can I target a province?", a: "Yes. Add South Africa and narrow it to a region such as Gauteng or Western Cape, or to a city." },
      { q: "What do I pay in?", a: "Prices are shown and charged in US dollars." },
    ],
  }),
  loc("advertise-in-the-uk", "the UK", ["GB"], {
    lead: "Run video and banner ads in the United Kingdom on Frenzsave, across the whole country or only in London, Manchester or the cities you choose.",
    why2: "Self-serve campaigns start small, so a UK shop can test a few days of advertising before spending more, and stop when it has learned enough.",
    tips: ["Match the landing page to the ad: same product, same price.", "Avoid fake urgency — countdowns that aren't real are refused.", "Use a short, captioned video for full-screen placements."],
    faq: [
      { q: "Can I target London only?", a: "Yes. Add the United Kingdom and narrow it to London." },
      { q: "Is there a minimum budget?", a: "The shortest package and the lowest views order are listed on the pricing page with today's prices." },
    ],
  }),
  loc("advertise-in-the-usa", "the USA", ["US"], {
    lead: "Advertise in the United States on Frenzsave — nationwide, by state, or only in the cities where you sell.",
    why2: "Target one state or a list of cities to keep spend where your customers are, and use the views-based option when you want to pay for a set number of views.",
    tips: ["Name the city or state in local offers.", "Show the product in use in the first two seconds of a video.", "Send people to a page that works on a phone."],
    faq: [
      { q: "Can I target a state?", a: "Yes. Add the United States and narrow it to a state, or to a city." },
      { q: "How many places can one campaign target?", a: "Up to 20 countries, regions or cities." },
    ],
  }),
  loc("advertise-in-india", "India", ["IN"], {
    lead: "Online video and banner ads for India — all of India, or Mumbai, Delhi, Bengaluru and the cities you choose.",
    why2: "City targeting lets a local business advertise only where it delivers, while a national brand shows the same ad across the country.",
    tips: ["Write in the language your customers search in.", "Keep the message to one line on images.", "Use a link that loads fast on mobile networks."],
    faq: [
      { q: "Can I target several Indian cities?", a: "Yes. Add India once for each city you want, up to 20 places in one campaign." },
      { q: "Can I pay in rupees?", a: "Prices are shown and charged in US dollars on our payment partner's checkout." },
    ],
  }),
  loc("advertise-in-africa", "Africa", ["NG", "GH", "KE", "ZA"], {
    lead: "One campaign for the African markets you sell in — choose the countries, then narrow any of them to a region or a city.",
    why2: "Pick up to 20 African countries, regions or cities in one booking. Each country is matched on its own, so you can show in all of Nigeria and only in Nairobi in the same campaign.",
    tips: ["Group countries with the same offer and the same language in one campaign.", "Use a separate campaign when the price or the product differs by country.", "Check results by campaign in your dashboard before widening the list."],
    faq: [
      { q: "Can I target all of Africa?", a: "Targets are countries, regions or cities, up to 20 in a campaign. To show everywhere, leave the location empty — the ad then shows in every location." },
      { q: "Do targeted ads show to people whose location is unknown?", a: "No. A targeted ad is shown only when the visitor's location matches one of your places." },
    ],
  }),
  {
    slug: "global-advertising",
    group: "location",
    keyword: "global advertising",
    title: "Global advertising — reach people in every country",
    description: "Run one ad campaign that shows worldwide on Frenzsave. No location limits, video and banner placements, prices in US dollars, launch in minutes.",
    h1: "Global advertising, in one campaign",
    lead: "Leave the location empty and your ad shows to visitors in every country, on every Frenzsave placement you book.",
    why: [
      "A campaign with no location targets is eligible for every visitor, wherever they are and including visitors whose location is unknown. That makes it the widest reach the platform offers.",
      "When you learn where your customers respond, start a second campaign targeted to those countries and keep the global one for awareness.",
    ],
    tips: ["Use visuals that need no translation.", "Keep the headline short and in plain English.", "Make sure your link works and ships to the countries you sell in."],
    faq: [
      { q: "Is a global campaign more expensive?", a: "No. Prices depend on the placement and the length or the number of views, not on the location." },
      { q: "Can I exclude one country?", a: "Not today. Targeting chooses places to include; to leave a country out, list the countries you do want." },
    ],
  },
  {
    slug: "geo-targeted-ads",
    group: "location",
    keyword: "geo-targeted ads",
    title: "Geo-targeted ads — show your ad only where you sell",
    description: "Geo-target your ads by country, region or city on Frenzsave. Up to 20 places per campaign, and visitors whose location is unknown never count.",
    h1: "Geo-targeted ads by country, region and city",
    lead: "Choose up to 20 places — whole countries, regions or single cities — and your ad shows only to visitors located there.",
    why: [
      "Each target is a country, optionally narrowed to a region or a city. A visitor sees the ad when their location matches any one of your targets.",
      "Targeting fails closed: when a visitor's location can't be read, they are shown only ads with no targeting. You never pay for a view that can't be placed in your area.",
    ],
    tips: ["Start with the places you already deliver to.", "Use one campaign per offer, not per city — add the cities as targets.", "Watch delivery: a very small area fills more slowly."],
    faq: [
      { q: "How is a visitor's location known?", a: "From the location of the visitor's connection, read when the page loads. Their network address is never stored." },
      { q: "Will a tightly targeted campaign deliver all its views?", a: "Views campaigns deliver as visitors in your places arrive. A very small area can take longer; the campaign page shows its progress." },
    ],
  },
  {
    slug: "city-targeted-ads",
    group: "location",
    keyword: "city targeted ads",
    title: "City-targeted ads — advertise to one city or several",
    description: "Show your ad only in the cities you choose. City-level targeting on Frenzsave for shops, restaurants, events and local services.",
    h1: "Ads for the cities you choose",
    lead: "Pick a city — or up to 20 — and only visitors in those cities see your ad.",
    why: [
      "City targets suit businesses with a physical reach: a restaurant, a salon, a gym, an event venue, a delivery zone. Your budget stays in the city where people can actually come to you.",
      "You can combine cities in different countries in one campaign, and mix them with whole countries when part of your business ships everywhere.",
    ],
    tips: ["Name the city or the neighbourhood in the ad.", "Add the address or the delivery area on the landing page.", "Run short campaigns around local moments — weekends, holidays, events."],
    faq: [
      { q: "How many cities can I target?", a: "Up to 20 places per campaign, each a city, a region or a whole country." },
      { q: "Can I target a neighbourhood?", a: "The smallest target is a city." },
    ],
  },
  {
    slug: "local-business-advertising",
    group: "location",
    keyword: "local business advertising",
    title: "Local business advertising — reach customers near you",
    description: "Affordable online advertising for local businesses. Show your ad only in your city or region on Frenzsave, from a few days at a time.",
    h1: "Advertising for local businesses",
    lead: "Bring customers from your own area: target your city or region, start with a short campaign and change the ad whenever you like.",
    why: [
      "A local shop doesn't need to pay for views across the world. Target your city, and the ad is shown only to people there.",
      "Self-serve campaigns can be as short as the shortest package on the pricing page, so you can advertise a weekend offer without a long commitment.",
    ],
    tips: ["Show your shop, your team or your product — real photos beat stock images.", "Put the offer and the area in the headline.", "Link to a page with your address, hours and a way to order or call."],
    faq: [
      { q: "I've never advertised online. Is it hard?", a: "No. Upload a picture or video, write a headline, choose your city and pay. Your ad is checked automatically and starts when it passes." },
      { q: "Can someone set it up for me?", a: "Yes. Apply for a managed campaign and the team prepares it with you." },
    ],
  },

  /* ── who it reaches ──────────────────────────────────────────────────────────────────────────────────────── */
  {
    slug: "fashion-advertising",
    group: "interest",
    interest: "fashion",
    keyword: "fashion advertising",
    title: "Fashion advertising — reach people who save style videos",
    description: "Advertise your fashion brand, boutique or clothing line on Frenzsave. Fashion ads are shown more often to people who save outfit and style videos.",
    h1: "Fashion advertising for brands and boutiques",
    lead: "People save outfit videos, try-ons and street style every day on Frenzsave. Fashion ads are shown to them more often.",
    why: [
      "When someone saves fashion videos, their device remembers the topic. Ads whose headline, description or link read as fashion are then picked for them more often in the full-screen and reward moments, and come first in banners.",
      "That history stays on the visitor's device and fades over two weeks, so the matching follows what people like now.",
    ],
    tips: ["Use words like outfit, dress, sneakers or boutique in the headline so the ad is read as fashion.", "Show the piece being worn, not flat on a table.", "Link straight to the product, with sizes and price."],
    faq: [
      { q: "Will only fashion fans see my ad?", a: "No. Matching people see it more often; everyone else can still be shown it in its normal turn." },
      { q: "Can I target a city as well?", a: "Yes. Location targeting and interest matching work together." },
    ],
  },
  {
    slug: "beauty-brand-advertising",
    group: "interest",
    interest: "beauty",
    keyword: "beauty brand advertising",
    title: "Beauty brand advertising — skincare, makeup and salons",
    description: "Advertise skincare, makeup, hair and salon services on Frenzsave. Beauty ads are shown more often to people who save beauty and GRWM videos.",
    h1: "Advertising for beauty brands and salons",
    lead: "Makeup tutorials, skincare routines and hair transformations are among the videos people save. Beauty ads find those people more often.",
    why: [
      "An ad that reads as beauty — skincare, makeup, lashes, salon — is matched to visitors who save beauty videos and shown to them more often.",
      "Salons and stylists can add city targeting so the ad reaches people close enough to book.",
    ],
    tips: ["Show a real before-and-after, honestly — no edited results.", "Name the product or the service in the headline.", "Link to booking or the product page, not your home page."],
    faq: [
      { q: "Are before-and-after images allowed?", a: "Yes, if they are real. Fake claims and false promises are refused under the Advertising Rules." },
      { q: "Can a salon advertise to one city?", a: "Yes. Add your city as a target." },
    ],
  },
  {
    slug: "tech-advertising",
    group: "interest",
    interest: "tech",
    keyword: "tech advertising",
    title: "Tech advertising — gadgets, apps and software",
    description: "Advertise phones, gadgets, apps and software on Frenzsave. Tech ads reach people who save unboxing, review and coding videos more often.",
    h1: "Advertising for tech products, apps and gadgets",
    lead: "Unboxings, phone reviews and coding tutorials are saved on Frenzsave every day. Tech ads are shown to those people more often.",
    why: [
      "Ads that read as tech — phone, laptop, software, AI, gadget — are matched to visitors who save tech videos.",
      "Frenzsave itself is a tool people use on phones and computers, so a tech product is shown to an audience already comfortable trying new tools.",
    ],
    tips: ["Show the product doing one thing well in the first seconds.", "Put the price or the free trial in the headline.", "Link to a page that explains the product without a sign-up wall."],
    faq: [
      { q: "Can I promote a software free trial?", a: "Yes, if the trial is real and the terms are clear on your landing page." },
      { q: "Are crypto ads allowed?", a: "Fake investment opportunities and deceptive financial claims are refused. Every ad and link is checked against the Advertising Rules." },
    ],
  },
  {
    slug: "gaming-advertising",
    group: "interest",
    interest: "gaming",
    keyword: "gaming advertising",
    title: "Gaming advertising — reach players who save game clips",
    description: "Advertise games, gaming gear and esports events on Frenzsave. Gaming ads are shown more often to people who save gameplay and esports clips.",
    h1: "Gaming advertising for games, gear and esports",
    lead: "Gameplay clips, highlights and esports moments are saved on Frenzsave. Gaming ads reach those players more often.",
    why: [
      "Ads that read as gaming — game titles, consoles, esports, streams — are matched to visitors who save gaming videos and shown to them more often.",
      "Video placements suit games: a few seconds of real gameplay says more than any banner.",
    ],
    tips: ["Open on real gameplay, not a logo.", "Say where to play — platform and price — in the headline.", "Use the reward video placement for players who choose to watch."],
    faq: [
      { q: "Can I advertise a mobile game?", a: "Yes. Link to your store page or website." },
      { q: "Is betting allowed?", a: "Only where it is legal, and never with misleading claims. You are responsible for complying with the law where your ad is shown." },
    ],
  },
  {
    slug: "music-promotion",
    group: "interest",
    interest: "music",
    keyword: "music promotion",
    title: "Music promotion — promote your song, album or concert",
    description: "Promote new music, albums and concerts on Frenzsave. Music ads are shown more often to people who save music, dance and concert videos.",
    h1: "Music promotion for artists, labels and events",
    lead: "Music videos, dance challenges and live performances are some of the most saved videos. Promote your release to the people saving them.",
    why: [
      "Ads that read as music — song, album, afrobeats, amapiano, concert — are matched to visitors who save music and dance videos.",
      "Use city targeting for a concert and worldwide reach for a release: two campaigns, one account.",
    ],
    tips: ["Use the hook of the song in the first seconds.", "Link to one place to listen, or to the ticket page.", "Run a short campaign in release week, then extend what works."],
    faq: [
      { q: "Can I promote a concert in one city?", a: "Yes. Target the city and link to the ticket page." },
      { q: "Can I use music in my video ad?", a: "Yes, if you have the rights to it. Videos play muted until the viewer turns the sound on, so show the artist and the title on screen." },
    ],
  },
  {
    slug: "sports-advertising",
    group: "interest",
    interest: "sports",
    keyword: "sports advertising",
    title: "Sports advertising — football, fitness and sports brands",
    description: "Advertise sports gear, gyms, fitness apps and sports events on Frenzsave. Sports ads reach people who save football and workout videos more often.",
    h1: "Sports and fitness advertising",
    lead: "Goals, highlights and workouts are saved every match day. Sports and fitness ads are shown to those fans more often.",
    why: [
      "Ads that read as sports — football, basketball, gym, workout — are matched to visitors who save sports and fitness videos.",
      "Short campaigns around big matches or the new year let a gym or a sports brand advertise when interest is highest.",
    ],
    tips: ["Time the campaign around the event your customers follow.", "Show the product in action.", "Make the offer clear: a free class, a discount, a launch date."],
    faq: [
      { q: "Can a gym advertise only to its city?", a: "Yes. Add the city as a target." },
      { q: "How quickly can a campaign start before a match?", a: "Once paid and through the automated checks. Book ahead to be safe." },
    ],
  },
  {
    slug: "food-and-restaurant-advertising",
    group: "interest",
    interest: "food",
    keyword: "restaurant advertising",
    title: "Restaurant and food advertising — fill tables and orders",
    description: "Advertise your restaurant, food delivery or food brand on Frenzsave. Food ads reach people who save recipe and food videos, in the city you choose.",
    h1: "Advertising for restaurants and food brands",
    lead: "Recipes, cooking videos and food reviews are saved every day. Show your restaurant or your food brand to the people saving them, in your own city.",
    why: [
      "Ads that read as food — restaurant, recipe, chef, delivery — are matched to visitors who save food videos and shown to them more often.",
      "City targeting keeps a restaurant's budget where its customers are; a packaged food brand can show nationwide.",
    ],
    tips: ["Show the dish, close up and well lit.", "Put the area you deliver to in the ad.", "Link to the menu or the ordering page."],
    faq: [
      { q: "Can I advertise a delivery area?", a: "Yes. Target the cities you deliver to, up to 20 places." },
      { q: "Can I run a lunchtime-only ad?", a: "Campaigns run all day; time-of-day scheduling isn't offered today." },
    ],
  },
  {
    slug: "travel-advertising",
    group: "interest",
    interest: "travel",
    keyword: "travel advertising",
    title: "Travel advertising — hotels, tours and travel agencies",
    description: "Advertise hotels, tours, flights and travel services on Frenzsave. Travel ads are shown more often to people who save travel and holiday videos.",
    h1: "Travel advertising for hotels, tours and agencies",
    lead: "Holiday clips, hotel tours and travel guides are saved by people planning their next trip. Travel ads reach them more often.",
    why: [
      "Ads that read as travel — hotel, tour, flight, holiday — are matched to visitors who save travel videos.",
      "Target the countries your guests come from, not only where your hotel is: that is where the booking decision is made.",
    ],
    tips: ["Lead with the view, the room or the experience.", "Show a real price from a real date.", "Link straight to booking."],
    faq: [
      { q: "Should I target where my hotel is, or where guests live?", a: "Usually where guests live. Add those countries or cities as targets." },
      { q: "Can visa agencies advertise?", a: "Yes, with honest claims. Fake promises and fraudulent services are refused." },
    ],
  },
  {
    slug: "finance-advertising",
    group: "interest",
    interest: "money",
    keyword: "finance advertising",
    title: "Finance and business advertising — for legitimate services",
    description: "Advertise banking, savings, accounting and business services on Frenzsave. Honest finance ads reach people who save business and money videos.",
    h1: "Advertising for finance and business services",
    lead: "Business tips, savings advice and side-hustle stories are saved by people working on their money. Legitimate finance and business services can reach them more often.",
    why: [
      "Ads that read as money or business — banking, savings, accounting, small business — are matched to visitors who save those videos.",
      "Every finance ad and link is checked. Fake investment opportunities, deceptive financial claims and pages that collect card or bank details under false pretences are refused, which keeps the placement trustworthy for honest services.",
    ],
    tips: ["State fees and terms plainly on the landing page.", "Never promise returns.", "Use your registered business name in the ad."],
    faq: [
      { q: "Which finance ads are refused?", a: "Fake investment opportunities, deceptive financial claims, phishing and anything that asks for passwords, codes or card details under false pretences." },
      { q: "Can a bank target one country?", a: "Yes. Target the countries where you are licensed to operate." },
    ],
  },
  {
    slug: "education-advertising",
    group: "interest",
    interest: "education",
    keyword: "education advertising",
    title: "Education advertising — schools, courses and tutors",
    description: "Advertise schools, online courses, tutors and exam prep on Frenzsave. Education ads reach people who save tutorials and study videos more often.",
    h1: "Advertising for schools, courses and tutors",
    lead: "Tutorials, lessons and exam tips are saved by students and lifelong learners. Education ads are shown to them more often.",
    why: [
      "Ads that read as education — course, school, tutorial, exam — are matched to visitors who save learning videos.",
      "Schools can target their city; online courses can show worldwide.",
    ],
    tips: ["Say exactly what the learner will be able to do.", "Show a real lesson moment, not just a logo.", "Link to the course page with price and schedule."],
    faq: [
      { q: "Can I advertise a free webinar?", a: "Yes. Link to the sign-up page and say it is free in the ad." },
      { q: "Can a school target one city?", a: "Yes. Add the city as a target." },
    ],
  },
  {
    slug: "entertainment-advertising",
    group: "interest",
    interest: "comedy",
    keyword: "entertainment advertising",
    title: "Entertainment advertising — comedy, shows and creators",
    description: "Promote comedy shows, skits, creators and entertainment brands on Frenzsave. Entertainment ads reach people who save comedy and skit videos.",
    h1: "Entertainment advertising for shows and creators",
    lead: "Skits, memes and comedy clips are saved and shared constantly. Promote your show, your channel or your brand to the people saving them.",
    why: [
      "Ads that read as comedy or entertainment — skit, comedy, show, prank — are matched to visitors who save those videos.",
      "Creators on Frenzsave can also earn by bringing businesses to advertise, through the creator referral programme.",
    ],
    tips: ["Be funny in the first two seconds, or not at all.", "Show the face people will recognise.", "Link to where to watch or buy tickets."],
    faq: [
      { q: "Can a comedian promote a live show?", a: "Yes. Target the city of the show and link to tickets." },
      { q: "Can I promote my channel?", a: "Yes. Link to your channel or profile." },
    ],
  },
  {
    slug: "church-and-faith-advertising",
    group: "interest",
    interest: "faith",
    keyword: "church advertising",
    title: "Church and faith advertising — services, events and media",
    description: "Advertise church services, faith events, gospel music and devotional media on Frenzsave, to people who save worship and sermon videos.",
    h1: "Advertising for churches and faith organisations",
    lead: "Worship music, sermons and devotionals are saved and replayed. Invite people to your services, events and media.",
    why: [
      "Ads that read as faith — church, worship, gospel, sermon — are matched to visitors who save faith videos and shown to them more often.",
      "City targeting fits a church inviting its neighbourhood; ministries with online services can show everywhere.",
    ],
    tips: ["Give the date, time and place in the ad.", "Use a real photo or clip from your service.", "Link to directions or the live stream."],
    faq: [
      { q: "Can a church target its city?", a: "Yes. Add the city as a target." },
      { q: "Can we promote a gospel album?", a: "Yes. Link to where to listen." },
    ],
  },
  {
    slug: "family-and-parenting-advertising",
    group: "interest",
    interest: "family",
    keyword: "parenting advertising",
    title: "Family and parenting advertising — baby, kids and weddings",
    description: "Advertise baby products, kids' services, family events and wedding services on Frenzsave, to people who save family and parenting videos.",
    h1: "Advertising for family, parenting and wedding businesses",
    lead: "Parenting tips, family moments and wedding videos are saved by people planning for the people they love.",
    why: [
      "Ads that read as family — baby, kids, parenting, wedding — are matched to visitors who save those videos.",
      "Wedding planners, photographers and venues can target the cities they work in.",
    ],
    tips: ["Show real families and real results.", "Be clear about ages, sizes or packages.", "Link to prices or booking."],
    faq: [
      { q: "Can I advertise wedding services in one city?", a: "Yes. Add that city as a target." },
      { q: "Are ads for children's products allowed?", a: "Yes, aimed at parents, and following the Advertising Rules and the law where the ad shows." },
    ],
  },
  {
    slug: "car-dealer-advertising",
    group: "interest",
    interest: "cars",
    keyword: "car dealer advertising",
    title: "Car dealer advertising — cars, bikes and auto services",
    description: "Advertise cars, motorbikes, dealerships and auto services on Frenzsave. Auto ads reach people who save car and driving videos more often.",
    h1: "Advertising for car dealers and auto services",
    lead: "Car reviews, walkarounds and racing clips are saved by people who love cars — and by people about to buy one.",
    why: [
      "Ads that read as cars — car, auto, Toyota, Benz, bike — are matched to visitors who save car videos.",
      "Dealers and mechanics can target the cities they serve.",
    ],
    tips: ["Walk around the real car on video.", "Put the model, year and price in the headline.", "Link to the listing with photos and contact details."],
    faq: [
      { q: "Can I advertise a single car?", a: "Yes. A short campaign for one listing is fine." },
      { q: "Can a mechanic target one city?", a: "Yes. Add the city as a target." },
    ],
  },
  {
    slug: "movie-promotion",
    group: "interest",
    interest: "movies",
    keyword: "movie promotion",
    title: "Movie promotion — films, series and trailers",
    description: "Promote films, series, Nollywood releases and trailers on Frenzsave. Movie ads reach people who save trailers and film clips more often.",
    h1: "Promote your film or series",
    lead: "Trailers, scenes and series clips are saved by people deciding what to watch next.",
    why: [
      "Ads that read as movies — film, series, trailer, Nollywood, anime — are matched to visitors who save those videos.",
      "Run the trailer as a video ad and link to tickets or the streaming page; target the cities where the film is showing.",
    ],
    tips: ["Use the strongest seconds of the trailer first.", "Put the release date on screen.", "Link to tickets or the streaming page."],
    faq: [
      { q: "Can I target cinemas' cities?", a: "Yes. Add each city as a target, up to 20." },
      { q: "How long can a video ad be?", a: "The limits for each placement are listed on its card on the Ad placements page." },
    ],
  },
  {
    slug: "health-and-wellness-advertising",
    group: "interest",
    interest: "health",
    keyword: "health and wellness advertising",
    title: "Health and wellness advertising — clinics, nutrition, yoga",
    description: "Advertise clinics, pharmacies, nutrition, yoga and wellness services on Frenzsave, to people who save health and wellness videos.",
    h1: "Advertising for health and wellness",
    lead: "Wellness routines, nutrition tips and yoga sessions are saved by people looking after themselves.",
    why: [
      "Ads that read as health — wellness, nutrition, clinic, yoga — are matched to visitors who save those videos.",
      "Health claims must be honest: fake claims and false promises are refused, which protects honest providers.",
    ],
    tips: ["Never promise a cure or a result you can't stand behind.", "Show your qualified team or your real facility.", "Link to booking or opening hours."],
    faq: [
      { q: "Can a clinic target one city?", a: "Yes. Add the city as a target." },
      { q: "Are weight-loss ads allowed?", a: "Only with honest claims. Fake claims, fake testimonials and false promises are refused." },
    ],
  },

  /* ── the ad itself ──────────────────────────────────────────────────────────────────────────────────────── */
  {
    slug: "video-ads",
    group: "format",
    keyword: "video ads",
    title: "Video ads — run video advertising on Frenzsave",
    description: "Run video ads on Frenzsave: full-screen and reward video placements, MP4 or MOV converted for every device, billed by days or by views.",
    h1: "Video ads that play where people watch videos",
    lead: "Frenzsave is where people save and watch videos — a natural place for yours. Upload a video and it is converted to play on every device.",
    why: [
      "Video placements show your ad in full-screen moments and as reward videos people choose to watch. Videos play muted, stop when closed, and a reward view counts only when it really plays to the end.",
      "Upload MP4 or MOV. The file is converted once for every screen, so it starts quickly on phones and computers alike.",
    ],
    tips: ["Show your product in the first two seconds.", "Add captions or on-screen text — most people watch muted.", "End on one clear action."],
    faq: [
      { q: "Which video formats can I upload?", a: "MP4 and MOV. Each placement's length and size limits are listed on the Ad placements page." },
      { q: "Do videos play with sound?", a: "They start muted. The viewer can turn the sound on." },
    ],
  },
  {
    slug: "banner-ads",
    group: "format",
    keyword: "banner ads",
    title: "Banner ads — image banners in the Feed and Reels",
    description: "Book banner ads on Frenzsave: image banners in the Feed and Reels, fitted to every screen without cropping, billed by days or by views.",
    h1: "Banner ads, fitted to every screen",
    lead: "Banners sit in the places people scroll. Upload one image and it is fitted to each screen without cropping.",
    why: [
      "Banner placements rotate the live campaigns booked for them, so your ad shares the space fairly with other advertisers — or book All slots to be in every rotation at once.",
      "Banners put ads matching a visitor's saved interests first, so a well-worded banner reaches the right people sooner.",
    ],
    tips: ["One message, in text big enough to read on a phone.", "Keep text and logos away from the edges.", "Use a strong contrast between text and background."],
    faq: [
      { q: "What size should my banner be?", a: "Each placement's recommended size is on its card on the Ad placements page. Images are fitted, never cropped." },
      { q: "Can I change the banner while it runs?", a: "Yes. The current one keeps showing until the new one passes its checks." },
    ],
  },
  {
    slug: "full-screen-ads",
    group: "format",
    keyword: "full screen ads",
    title: "Full-screen ads — interstitial image and video ads",
    description: "Run full-screen (interstitial) ads on Frenzsave with a close button from the first frame and a minimum gap between moments. Image or video.",
    h1: "Full-screen ads with room to breathe",
    lead: "A full-screen ad gets the whole screen for a moment — with a close button from the first frame, so people never feel trapped.",
    why: [
      "Each full-screen moment has a minimum gap, so the same person isn't shown one over and over. That keeps attention high when your ad does appear.",
      "Full-screen moments pick ads that match a visitor's saved interests more often, so relevant ads take more of the turns.",
    ],
    tips: ["Design for a phone held upright.", "Make the action obvious, and never fake a close or play button — that is refused.", "Use video for movement, an image for a simple offer."],
    faq: [
      { q: "Can people close the ad?", a: "Yes, from the first frame." },
      { q: "How often does one person see a full-screen ad?", a: "Each full-screen moment has a minimum gap, set by Frenzsave, between appearances." },
    ],
  },
  {
    slug: "rewarded-video-ads",
    group: "format",
    keyword: "rewarded video ads",
    title: "Rewarded video ads — viewers choose to watch",
    description: "Rewarded video ads on Frenzsave are watched by people who chose to, to unlock an HD or batch download. A view counts only when it plays to the end.",
    h1: "Rewarded video ads people choose to watch",
    lead: "Some people choose to watch a short video to unlock an HD or batch download. Your ad can be that video.",
    why: [
      "A reward video is shown only to people who opted in, so it isn't an interruption — it is part of something they wanted.",
      "It counts as completed only when it really plays to the end, so the views you pay for are complete views.",
    ],
    tips: ["Tell a short story with a beginning, a middle and a clear end.", "Put your offer in the final seconds, when attention is highest.", "Keep it within the placement's length limit."],
    faq: [
      { q: "What do viewers get for watching?", a: "An HD or batch download on Frenzsave." },
      { q: "When does a reward view count?", a: "Only when the video really plays to the end." },
    ],
  },
  {
    slug: "image-ads",
    group: "format",
    keyword: "image ads",
    title: "Image ads — simple picture ads for any business",
    description: "Create image ads on Frenzsave from one picture, a headline and a link. Fitted to every placement without cropping, checked automatically, live fast.",
    h1: "Image ads from one picture and a headline",
    lead: "No video? No problem. One good image, a headline, a short description and a link are all an image ad needs.",
    why: [
      "Images are resized to fit each placement without cropping, so one upload works in banners and full-screen moments.",
      "Image ads are the quickest to make and to change: replace the picture any time and the new one goes live after its checks.",
    ],
    tips: ["Use a real photo of the product or the place.", "Keep the words on the image short.", "Test two images in two short campaigns."],
    faq: [
      { q: "Which image files can I upload?", a: "Common image formats; each placement's requirements are listed on the Ad placements page." },
      { q: "Will my image be cropped?", a: "No. Images are fitted, never cropped — keep important text away from the edges." },
    ],
  },
  {
    slug: "mobile-advertising",
    group: "format",
    keyword: "mobile advertising",
    title: "Mobile advertising — ads made for phones",
    description: "Mobile advertising on Frenzsave: banners, full-screen and video ads designed for phones, where most people save and watch videos.",
    h1: "Mobile advertising, built for the phone",
    lead: "Frenzsave is used on phones all day — in the browser and as an installed app. Every placement is designed for a phone held in one hand.",
    why: [
      "Placements are laid out for small screens first, and images and videos are fitted to each one, so your ad reads well on any phone.",
      "Video is converted to play smoothly on mobile networks, so it starts quickly even where data is slow.",
    ],
    tips: ["Check your ad on a phone before you pay — the preview shows it.", "Use large text and one action.", "Make your landing page fast on mobile data."],
    faq: [
      { q: "Do ads show on computers too?", a: "Yes. The same placements appear on computers, fitted to the larger screen." },
      { q: "Can I preview my ad on a phone?", a: "Yes. The campaign wizard shows a preview before you pay." },
    ],
  },
  {
    slug: "short-video-ads",
    group: "format",
    keyword: "short video ads",
    title: "Short video ads — quick vertical video advertising",
    description: "Run short video ads on Frenzsave next to the short videos people save from TikTok, Reels and Shorts. Upload MP4 or MOV, converted for every device.",
    h1: "Short video ads, next to the short videos people save",
    lead: "People come to Frenzsave to save short videos. A short video ad speaks the same language.",
    why: [
      "Short, vertical videos fit the placements and the habits of the people seeing them — they already watch this format all day.",
      "One upload is converted for every device, so you can reuse the short video you made for your social pages.",
    ],
    tips: ["Reuse your best-performing social video.", "Hook in one second, product in two.", "Add text on screen for muted viewing."],
    faq: [
      { q: "Can I reuse a TikTok or Reels video?", a: "Yes, if you own it. Upload the original file, ideally without another app's watermark." },
      { q: "Vertical or horizontal?", a: "Vertical suits phones best; each placement's recommended shape is on the Ad placements page." },
    ],
  },
  {
    slug: "display-advertising",
    group: "format",
    keyword: "display advertising",
    title: "Display advertising — banners and full-screen display ads",
    description: "Display advertising on Frenzsave: image and video display ads in banners and full-screen placements, with live prices and self-serve booking.",
    h1: "Display advertising without the ad network",
    lead: "Book display ads directly with the site that shows them — no network in the middle, and prices you see before you pay.",
    why: [
      "Every placement, its format and its price are on this site. You choose exactly where your ad shows, rather than buying into an opaque network.",
      "Ads are checked automatically, and the same Advertising Rules apply to every advertiser, so your brand sits next to honest ads.",
    ],
    tips: ["Pick placements, not just a budget.", "Use All slots when you want maximum presence.", "Review results in your dashboard after the first days."],
    faq: [
      { q: "Do you sell through ad networks?", a: "Campaigns on this site are booked directly with Frenzsave." },
      { q: "Where can I see every placement?", a: "On the Ad placements page, with formats and prices." },
    ],
  },

  /* ── what you want from it ──────────────────────────────────────────────────────────────────────────────── */
  {
    slug: "affordable-advertising",
    group: "goal",
    keyword: "affordable advertising",
    title: "Affordable advertising — online ads from a few dollars",
    description: "Affordable online advertising on Frenzsave: short campaigns from a few dollars, prices shown upfront in US dollars, no long contracts.",
    h1: "Affordable advertising, priced in the open",
    lead: "See the price before you start, book as little as the shortest package, and stop when you have learned what you need.",
    why: [
      "Every price is on the pricing page, with live offers already applied. There is no minimum monthly spend and no contract.",
      "Choose a fixed number of days, or pay for a set number of views — whichever suits a small budget better.",
    ],
    tips: ["Start with one placement and a short package.", "Spend more only on the ad that works.", "Watch for live offers and volume discounts on views."],
    faq: [
      { q: "What is the cheapest way to start?", a: "The shortest package on the cheapest placement. Today's prices are below and on the pricing page." },
      { q: "Is there a contract?", a: "No. Each campaign is booked and paid on its own." },
    ],
  },
  {
    slug: "cheap-online-advertising",
    group: "goal",
    keyword: "cheap online advertising",
    title: "Cheap online advertising that still looks professional",
    description: "Low-cost online advertising on Frenzsave: banner and video ads from a few dollars, automatic checks, and honest delivery you can see.",
    h1: "Cheap online advertising, done properly",
    lead: "A small budget doesn't have to mean a poor-quality ad. Your ad gets the same placements, checks and reporting as everyone else's.",
    why: [
      "Low prices come from booking directly and from self-serve: you prepare the ad and pay online, and there is no sales team in the middle.",
      "A view needs at least half of the ad on screen for a full second, and automated, repeated and accidental activity is filtered out of your figures — on a small budget as on a big one.",
    ],
    tips: ["Make the ad yourself with a phone photo and clear text.", "Use location targeting so nothing is wasted.", "Use the views option to control spend exactly."],
    faq: [
      { q: "Are cheap views real views?", a: "Views are counted under the traffic-quality policy in the Advertising guide." },
      { q: "Can I set an exact budget?", a: "Yes. Buy a set number of views and you pay for exactly that." },
    ],
  },
  {
    slug: "small-business-advertising",
    group: "goal",
    keyword: "small business advertising",
    title: "Small business advertising — simple online ads that work",
    description: "Online advertising for small businesses: self-serve video and banner ads on Frenzsave, local targeting, prices upfront and a campaign live in minutes.",
    h1: "Advertising made for small businesses",
    lead: "You don't need an agency. Upload your ad, choose where it shows, pay, and it starts once it passes its checks.",
    why: [
      "The self-serve tool asks only for what an ad needs: a picture or a video, a headline, a description, a link and where to show it.",
      "Local targeting, short packages and live prices make it easy to try advertising with a budget you can afford to learn from.",
    ],
    tips: ["Advertise one product or one offer at a time.", "Target the area you serve.", "Check the dashboard and change what isn't working."],
    faq: [
      { q: "Do I need an account?", a: "Only to upload your ad and pay, so the campaign belongs to you." },
      { q: "Can you make the ad for me?", a: "Apply for a managed campaign and the team helps you prepare it." },
    ],
  },
  {
    slug: "startup-advertising",
    group: "goal",
    keyword: "startup advertising",
    title: "Startup advertising — test your message fast",
    description: "Advertising for startups on Frenzsave: short campaigns to test messages and markets, location targeting, and transparent per-view pricing.",
    h1: "Advertising for startups",
    lead: "Test a message, a market or a landing page quickly, with a budget a startup can justify.",
    why: [
      "Short campaigns and per-view pricing let you run small experiments: two headlines, two cities, two placements — and compare.",
      "Interest matching puts a product in front of people who save related videos, so early tests reach people likely to care.",
    ],
    tips: ["Change one thing per test.", "Use a dedicated landing page per campaign.", "Keep a log of what you tested and what you learned."],
    faq: [
      { q: "Can I run several small campaigns at once?", a: "Yes. Each campaign has its own results in your dashboard." },
      { q: "Do you offer credit for new advertisers?", a: "When a new-advertiser credit is live, it is shown on the pricing page." },
    ],
  },
  {
    slug: "app-promotion",
    group: "goal",
    keyword: "app promotion",
    title: "App promotion — advertise your mobile app",
    description: "Promote your mobile app on Frenzsave with video and banner ads that link to your store page. People already use Frenzsave on their phones.",
    h1: "Promote your app to people on their phones",
    lead: "People use Frenzsave on their phones every day. Show them your app with a short video, and link to your store page.",
    why: [
      "A short video of the app in use explains it better than a description; full-screen and reward placements give it the room.",
      "Ads that read as tech, gaming or your app's own topic are matched to people who save related videos.",
    ],
    tips: ["Record the app's main feature in under ten seconds.", "Link straight to the store page.", "Never use fake download buttons — they are refused."],
    faq: [
      { q: "Do you track app installs?", a: "Your dashboard shows views and clicks. Installs are measured in your app store or analytics, from the link you provide." },
      { q: "Can I link to the App Store and Google Play?", a: "Use one link per ad, or a page that sends each phone to the right store." },
    ],
  },
  {
    slug: "website-traffic",
    group: "goal",
    keyword: "website traffic ads",
    title: "Website traffic ads — send people to your site",
    description: "Drive visitors to your website with Frenzsave ads. Clicks are counted honestly, links are checked for safety, and results show in your dashboard.",
    h1: "Ads that send people to your website",
    lead: "Every ad carries a link. Make it worth the click, and Frenzsave sends interested people to your site.",
    why: [
      "Repeated clicks by the same person are capped each day, a click without a view first doesn't count, and automated traffic is filtered out of your figures.",
      "Every destination is checked for safety, and shortened or blocked links are refused — so visitors trust where the ad takes them.",
    ],
    tips: ["Send people to the exact page the ad talks about.", "Make that page fast on a phone.", "Add tracking parameters to your link to see the visits in your own analytics."],
    faq: [
      { q: "Can I use a link shortener?", a: "No. Shortened links are refused; use your real address." },
      { q: "Can I add UTM tags?", a: "Yes. Add them to your link and the visits show in your own analytics." },
    ],
  },
  {
    slug: "brand-awareness",
    group: "goal",
    keyword: "brand awareness campaigns",
    title: "Brand awareness campaigns — be seen, again and again",
    description: "Run brand awareness campaigns on Frenzsave with All slots, fixed-length packages or bulk views, across banners, full-screen and video placements.",
    h1: "Brand awareness campaigns",
    lead: "Get your brand seen across Frenzsave — in every rotation with All slots, or with a large views order at a volume discount.",
    why: [
      "All slots puts your ad into the rotation of every placement at once, so your brand appears wherever people are on Frenzsave.",
      "Large views orders earn volume discounts, shown on the pricing page, so awareness at scale costs less per view.",
    ],
    tips: ["Keep your logo and colours consistent across ads.", "Use video for memory, banners for frequency.", "Run long enough to be seen more than once."],
    faq: [
      { q: "What is All slots?", a: "One booking that places your ad in the rotation of every placement." },
      { q: "Are there discounts for large orders?", a: "Yes. Views orders earn volume discounts, listed on the pricing page." },
    ],
  },
  {
    slug: "product-launch-advertising",
    group: "goal",
    keyword: "product launch advertising",
    title: "Product launch advertising — make launch day count",
    description: "Advertise a product launch on Frenzsave with video and full-screen ads, location targeting and a campaign you can book ahead of launch day.",
    h1: "Advertising for a product launch",
    lead: "Book ahead, get your ad checked before the day, and be in front of people when your product goes live.",
    why: [
      "Book and pay ahead so the ad has passed its checks in time; the campaign starts as soon as it is live.",
      "Use video for the reveal, and target the cities or countries where the product is available on launch day.",
    ],
    tips: ["Show the product, the price and the date.", "Make sure the link works before launch.", "Plan a second, shorter campaign for the week after."],
    faq: [
      { q: "Can I schedule the start date?", a: "Campaigns start once they are paid and pass their checks. Plan the booking for the day you want it to start." },
      { q: "Can I swap the creative at launch?", a: "Yes. The new creative goes live after its checks; the old one keeps showing until then." },
    ],
  },
  {
    slug: "pay-per-view-advertising",
    group: "goal",
    keyword: "pay per view advertising",
    title: "Pay-per-view advertising — buy an exact number of views",
    description: "Pay-per-view advertising on Frenzsave: choose how many views you want, pay a price per 1,000, and get volume discounts on larger orders.",
    h1: "Pay for views, not for time",
    lead: "Choose how many views you want and see the price per 1,000. The campaign stops as soon as your views are delivered.",
    why: [
      "A views campaign is priced per 1,000 views (CPM). You know the total before you pay, and larger orders earn volume discounts.",
      "Views are counted under the traffic-quality policy and the views delivery terms in the Advertising guide, so what you pay for is clear.",
    ],
    tips: ["Use views when you want a fixed budget.", "Use days when you want a fixed presence.", "Pair views with location targeting to put every view where it counts."],
    faq: [
      { q: "What if the views aren't delivered by the end date?", a: "The views delivery terms in the Advertising guide explain what happens, including any automatic extension." },
      { q: "What counts as a view?", a: "The definition is in the traffic-quality policy in the Advertising guide." },
    ],
  },
  {
    slug: "cpm-advertising",
    group: "goal",
    keyword: "CPM advertising",
    title: "CPM advertising — low cost per 1,000 views",
    description: "CPM advertising on Frenzsave: transparent cost per 1,000 views on every placement sold by views, with live offers and volume discounts applied.",
    h1: "CPM advertising with prices in the open",
    lead: "Every placement sold by views shows its CPM — the price per 1,000 views — before you book.",
    why: [
      "CPMs are on the pricing page for each placement, with live promotions already applied and the list price struck through.",
      "Bigger orders earn volume discounts, and the views you buy are counted under a published traffic-quality policy.",
    ],
    tips: ["Compare CPMs across placements before choosing.", "Weigh a placement's format, not just its price.", "Use location targeting to make every 1,000 views relevant."],
    faq: [
      { q: "Is the CPM the same everywhere?", a: "Each placement has its own CPM, listed on the pricing page." },
      { q: "Do locations change the CPM?", a: "No. Targeting doesn't change the price." },
    ],
  },
  {
    slug: "self-serve-advertising",
    group: "goal",
    keyword: "self-serve advertising platform",
    title: "Self-serve advertising — launch a campaign in minutes",
    description: "Frenzsave's self-serve advertising platform: create, pay for and manage your own campaigns, with automatic checks and a dashboard for results.",
    h1: "Self-serve advertising, start to finish",
    lead: "Create the ad, choose the placement and the places, pay, and manage it all from your own dashboard.",
    why: [
      "The wizard walks through each step with a preview, the price and the rules before you pay. Ads are checked automatically and start on their own when they pass.",
      "From your dashboard you can replace the creative, pause the campaign and see its results.",
    ],
    tips: ["Have your image or video, headline and link ready before you start.", "Read the preview carefully.", "Check the dashboard after the first day."],
    faq: [
      { q: "How long does it take?", a: "A few minutes to set up. It goes live soon after payment, once the automated checks pass." },
      { q: "Can I pause?", a: "Yes. A fixed campaign still ends on its end date." },
    ],
  },
  {
    slug: "managed-ad-campaigns",
    group: "goal",
    keyword: "managed ad campaigns",
    title: "Managed ad campaigns — we plan and run it with you",
    description: "Apply for a managed advertising campaign on Frenzsave. The team helps plan placements, targeting and creative for brands with bigger goals.",
    h1: "Managed ad campaigns for brands",
    lead: "For bigger campaigns, apply and the Frenzsave team plans placements, timing and targeting with you.",
    why: [
      "A managed campaign starts with an application: your goals, budget and timing. The team replies with a plan across the placements that fit.",
      "The same Advertising Rules and reporting apply, and you stay in control of the creative and the spend.",
    ],
    tips: ["Say what success looks like in your application.", "Share your creative early.", "Tell us about any launch dates."],
    faq: [
      { q: "Who are managed campaigns for?", a: "Brands, agencies and businesses with larger or multi-placement campaigns." },
      { q: "How do I start?", a: "Fill in the application on the Apply page." },
    ],
  },
  {
    slug: "agency-advertising",
    group: "goal",
    keyword: "advertising for agencies",
    title: "Advertising for agencies — book campaigns for clients",
    description: "Agencies can book Frenzsave campaigns for their clients: self-serve or managed, clear prices in US dollars and per-campaign results.",
    h1: "Advertising for agencies",
    lead: "Run campaigns for your clients on Frenzsave — book them yourself, or apply for a managed campaign.",
    why: [
      "Each campaign has its own results, so reporting to each client stays simple.",
      "Prices are published, so you can quote clients accurately before you book.",
    ],
    tips: ["Name each campaign after the client.", "Use one landing page per client campaign.", "Apply for a managed campaign for multi-placement plans."],
    faq: [
      { q: "Can I manage several clients?", a: "Yes. Each campaign is separate, with its own results." },
      { q: "Can creators earn by referring businesses?", a: "Yes. The creator referral programme is described on the Offers page when it is running." },
    ],
  },
  {
    slug: "event-promotion",
    group: "goal",
    keyword: "event promotion",
    title: "Event promotion — sell tickets in the event's city",
    description: "Promote concerts, parties, conferences and church events on Frenzsave. Target the event's city and link straight to tickets.",
    h1: "Event promotion that reaches the right city",
    lead: "Target the city where your event happens, show the date and the line-up, and link straight to tickets.",
    why: [
      "City targeting means every view is someone who could actually come.",
      "Short, fixed-length packages fit the weeks before an event; a video of last year's event sells the next one.",
    ],
    tips: ["Date, place and price in the first glance.", "Use a clip from a past event.", "Link to the ticket page, not your home page."],
    faq: [
      { q: "Can I target several cities for a tour?", a: "Yes, up to 20 places in one campaign — or one campaign per stop." },
      { q: "When should I start?", a: "Book early enough for the ad to pass its checks and run for the days before the event." },
    ],
  },
  {
    slug: "ecommerce-advertising",
    group: "goal",
    keyword: "ecommerce advertising",
    title: "Ecommerce advertising — ads that sell products online",
    description: "Advertise your online store on Frenzsave with product video and image ads, interest matching and links straight to the product page.",
    h1: "Ecommerce advertising for online stores",
    lead: "Show the product, give the price, and link straight to the page where people can buy it.",
    why: [
      "Interest matching shows a store's ads more often to people who save related videos — fashion to fashion savers, gadgets to tech savers.",
      "Location targeting keeps ads to the places you ship to.",
    ],
    tips: ["One product per ad, with its price.", "Link to the product page, not the home page.", "Target only where you deliver."],
    faq: [
      { q: "Can I advertise many products?", a: "Run one campaign per product or collection to see which sells." },
      { q: "Can I show a discount?", a: "Yes, if it is real. Deceptive pricing is refused." },
    ],
  },
  {
    slug: "online-advertising-platform",
    group: "goal",
    keyword: "online advertising platform",
    title: "An online advertising platform with honest numbers",
    description: "Frenzsave Ads is an online advertising platform with published prices, location and interest targeting, safety checks and honest view counting.",
    h1: "An online advertising platform you can see into",
    lead: "Published prices, placements you choose, automatic safety checks and view counts you can understand.",
    why: [
      "Every placement and price is on this site, and every ad and link is checked against published Advertising Rules before it runs.",
      "Targeting by place and matching by interest work together, and the traffic-quality policy explains exactly how views and clicks are counted.",
    ],
    tips: ["Read the Advertising guide before your first campaign.", "Start self-serve, apply for managed when you grow.", "Use the dashboard to learn from every campaign."],
    faq: [
      { q: "Who runs Frenzsave Ads?", a: "Frenzsave, the video saver, creator studio and social app. Campaigns are booked directly with us." },
      { q: "Is there human support?", a: "Yes. Use the Contact page, or apply for a managed campaign." },
    ],
  },
];

const BY_SLUG = new Map(AD_TOPICS.map((t) => [t.slug, t]));

export function getAdTopic(slug: string): AdTopic | undefined {
  return BY_SLUG.get(slug as AdTopicSlug);
}

/** Up to `n` other pages from the same group, then from the rest — every page links onward. */
export function relatedTopics(t: AdTopic, n = 6): AdTopic[] {
  const i = AD_TOPIC_SLUGS.indexOf(t.slug);
  const same = AD_TOPICS.filter((o) => o.group === t.group && o.slug !== t.slug);
  const start = same.findIndex((o) => AD_TOPIC_SLUGS.indexOf(o.slug) > i);
  const rotated = start < 0 ? same : [...same.slice(start), ...same.slice(0, start)];
  return rotated.slice(0, n);
}

export const adTopicPath = (slug: string) => `/${slug}`;
