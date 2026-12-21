import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Nomi | Groceries, handled together",
  description:
    "Nomi is the AI grocery assistant for households and groups. Build shared carts through chat, coordinate orders, save receipts, and split every item fairly.",
  alternates: { canonical: "https://shopwithnomi.com" },
  openGraph: {
    title: "Nomi | Groceries, handled together",
    description:
      "One conversation for the grocery list, shared cart, order receipt, and expense split.",
    url: "https://shopwithnomi.com",
    siteName: "Nomi",
    type: "website",
  },
};

const taskChips = [
  ["＋", "Add our usual milk"],
  ["↗", "Split bread with Alex"],
  ["−", "Remove onions"],
  ["⌁", "Plan pizza night"],
  ["$", "Show our balances"],
  ["✓", "Make everything common"],
];

const useCases = [
  {
    number: "01",
    title: "Households",
    copy: "Keep the weekly list, shared cart, and running balances in one calm place.",
    accent: "lavender",
  },
  {
    number: "02",
    title: "Roommates",
    copy: "Know who wanted what—and split shared or personal items without a spreadsheet.",
    accent: "mint",
  },
  {
    number: "03",
    title: "Trips & parties",
    copy: "Plan the menu, collect requests, and settle one group order when the event is over.",
    accent: "peach",
  },
];

const faqs = [
  [
    "What is Nomi?",
    "Nomi is an AI grocery assistant built for groups. Message it naturally to find products, manage a shared cart, coordinate an order, save the receipt, and calculate each person’s share.",
  ],
  [
    "Does everyone need to write perfectly?",
    "No. Nomi is designed for ordinary group chat—short product names, misspellings, replies, tagged members, and follow-up corrections.",
  ],
  [
    "Can an item be personal or shared?",
    "Yes. An item can belong to one person, selected members, or everyone. You can change the allocation before or after the order and Nomi recalculates the split.",
  ],
  [
    "Does Nomi remember what we usually buy?",
    "Nomi can apply explicit personal preferences and learn repeated product choices while still asking when more than one option is genuinely plausible.",
  ],
  [
    "Does Nomi place orders with a retailer?",
    "Nomi currently coordinates your group cart and internal order workflow. You complete the store purchase separately, then record the receipt so the final expense reflects what was actually bought.",
  ],
  [
    "Who controls payments and expenses?",
    "The group stays in control. Nomi asks for the payer, shows the proposed split, and only records the expense after the appropriate confirmation.",
  ],
];

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10h11M11 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function BrandMark({ size = 30 }: { size?: number }) {
  return (
    <Image
      className={styles.brandMark}
      src="/brand/nomi-mark.svg"
      alt=""
      width={size}
      height={size}
    />
  );
}

function ProductThumb({ kind }: { kind: "bread" | "milk" }) {
  return (
    <span className={`${styles.productThumb} ${styles[kind]}`} aria-hidden="true">
      <span>{kind === "bread" ? "BREAD" : "MILK"}</span>
    </span>
  );
}

function HeroPhone() {
  return (
    <div className={styles.phoneWrap} aria-label="A Nomi group grocery conversation">
      <div className={styles.phoneGlow} />
      <div className={styles.phone}>
        <div className={styles.phoneNotch} />
        <div className={styles.phoneBar}>
          <span className={styles.homeBadge}>⌂</span>
          <span><strong>74 Hopkins ave</strong><small>3 members</small></span>
          <span className={styles.members}>♙♙</span>
          <Image className={styles.nomiAvatar} src="/brand/nomi-mark.svg" alt="" width={42} height={42} priority />
        </div>
        <div className={styles.phoneBody}>
          <div className={styles.youLabel}>You · 10:48 AM</div>
          <div className={styles.userBubble}>Add bread and our usual milk</div>
          <div className={styles.nomiMessage}>
            <div className={styles.nomiHead}>
              <Image className={styles.nomiAvatar} src="/brand/nomi-mark.svg" alt="Nomi" width={28} height={28} />
              <strong>Nomi</strong><small>10:48 AM</small>
            </div>
            <p>I found the household favorites.</p>
            <div className={styles.productCard}>
              <div className={styles.productTitle}><span>Bread</span><b>ADDED</b></div>
              <div className={styles.productLine}>
                <ProductThumb kind="bread" />
                <span><strong>Sara Lee Artesano</strong><small>20 oz · $4.29</small></span>
              </div>
            </div>
            <div className={styles.productCard}>
              <div className={styles.productTitle}><span>Milk</span><b>ADDED</b></div>
              <div className={styles.productLine}>
                <ProductThumb kind="milk" />
                <span><strong>Silk Almond Milk</strong><small>½ gal · $3.99</small></span>
              </div>
            </div>
          </div>
        </div>
        <div className={styles.phoneNav}>
          <b>◯<span>Chat</span></b>
          <span>♧<small>Cart</small></span>
          <span>▤<small>Orders</small></span>
          <span>▱<small>Expenses</small></span>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const year = new Date().getFullYear();
  return (
    <main className={styles.site}>
      <section className={styles.hero} id="top">
        <header className={styles.header}>
          <Link href="#top" className={styles.logo} aria-label="Nomi home"><BrandMark /><span>Nomi</span></Link>
          <nav className={styles.nav} aria-label="Main navigation">
            <Link href="#product">Product</Link><Link href="#how">How it works</Link><Link href="#groups">For groups</Link><Link href="#faq">Questions</Link>
          </nav>
          <div className={styles.headerActions}><a href="https://testflight.apple.com/join/yJByNASP" className={styles.darkButton}>Get the iOS beta <ArrowIcon /></a></div>
        </header>

        <div className={styles.heroGrid}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><span>●</span> Your shared grocery copilot</p>
            <h1>The grocery assistant your group can simply text.</h1>
            <p className={styles.lede}>Requests, shared carts, order receipts and fair splits. Nomi keeps the grocery run moving while everyone stays in the loop.</p>
            <div className={styles.heroActions}>
              <a href="https://testflight.apple.com/join/yJByNASP" className={styles.darkButton}>Get the iOS beta <ArrowIcon /></a>
              <Link href="#how" className={styles.textButton}>See how it works <span>↓</span></Link>
            </div>
            <div className={styles.heroNote}>
              <div className={styles.avatarStack}><span>A</span><span>S</span><span>J</span></div>
              <p><strong>Made for real group chat.</strong><br />Short messages, changing minds and all.</p>
            </div>
          </div>
          <HeroPhone />
        </div>

        <div className={styles.taskMarquee} aria-label="Things you can ask Nomi">
          <div>{[...taskChips, ...taskChips].map(([icon, label], index) => <span className={styles.taskChip} key={`${label}-${index}`}><i>{icon}</i>{label}</span>)}</div>
        </div>
      </section>

      <section className={styles.intro} id="product">
        <p className={styles.sectionTag}>One conversation. The whole grocery run.</p>
        <h2>From “we need milk” to “who owes what?”</h2>
        <p>Nomi understands the messy middle between a group message and a settled receipt.</p>
      </section>

      <section className={styles.featureStack} id="how">
        <article className={`${styles.feature} ${styles.featureLilac}`}>
          <div className={styles.featureCopy}>
            <span className={styles.featureNumber}>01 · Ask naturally</span>
            <h3>Your grocery list already lives in the chat.</h3>
            <p>Add five things without commas. Misspell a brand. Reply to an older message. Tag a roommate. Nomi turns the conversation into an organized cart.</p>
            <ul><li>Understands multiple products in one message</li><li>Offers choices only when a decision is needed</li><li>Handles quantities, removals and corrections</li></ul>
          </div>
          <div className={styles.chatDemo}>
            <div className={styles.chatDate}>TODAY</div>
            <div className={styles.demoIncoming}><b>Alex</b><span>Can we get milk onions tomatoes and ginger garlic paste?</span></div>
            <div className={styles.demoNomi}>
              <div><Image className={styles.nomiAvatar} src="/brand/nomi-mark.svg" alt="" width={32} height={32} /><b>Nomi</b></div>
              <p>Got it. I found a match for each item—pick between the two milk options below.</p>
              <span className={styles.miniChoice}>Almond milk <b>2 options →</b></span>
            </div>
            <div className={styles.demoOutgoing}>The first one</div>
          </div>
        </article>

        <article className={`${styles.feature} ${styles.featureMint}`}>
          <div className={styles.cartDemo}>
            <div className={styles.demoCardHeader}><span>Shared cart</span><b>8 items</b></div>
            <div className={styles.demoCartLine}><ProductThumb kind="bread" /><span><b>Artesano Bread</b><small>2 × $4.29</small></span><strong>$8.58</strong></div>
            <div className={styles.demoCartLine}><ProductThumb kind="milk" /><span><b>Almond Milk</b><small>1 × $3.99</small></span><strong>$3.99</strong></div>
            <div className={styles.demoCartLine}><span className={styles.tomatoThumb}>●</span><span><b>Roma Tomatoes</b><small>1 × $1.97</small></span><strong>$1.97</strong></div>
            <div className={styles.preferencePill}><span>↻</span><div><b>Household favorite recognized</b><small>Nomi used your usual bread</small></div></div>
          </div>
          <div className={styles.featureCopy}>
            <span className={styles.featureNumber}>02 · Shop as a group</span>
            <h3>A shared cart that gets smarter—not noisier.</h3>
            <p>Everyone sees the same cart. Nomi remembers deliberate preferences and repeated choices, while keeping personal and household favorites separate.</p>
            <ul><li>One live cart for every member</li><li>Personal, selected-member or common items</li><li>Fuzzy matching for brands and misspellings</li></ul>
          </div>
        </article>

        <article className={`${styles.feature} ${styles.featurePeach}`}>
          <div className={styles.featureCopy}>
            <span className={styles.featureNumber}>03 · Settle fairly</span>
            <h3>The receipt becomes a clean split.</h3>
            <p>Choose the payer, record what was actually purchased, and let Nomi calculate each share item by item—even when the split changes later.</p>
            <ul><li>Review before anything enters Expenses</li><li>Update allocations after an order</li><li>Download a formatted PDF receipt anytime</li></ul>
          </div>
          <div className={styles.receiptDemo}>
            <div className={styles.receiptTop}><BrandMark size={28} /><span>NOMI</span></div><p>GROUP GROCERY RECEIPT</p><div className={styles.receiptRule} />
            <div className={styles.receiptRow}><span>Order #42</span><span>PAID</span></div><div className={styles.receiptRow}><span>Subtotal</span><span>$36.50</span></div><div className={styles.receiptRow}><span>Fees / taxes</span><span>$2.70</span></div><div className={`${styles.receiptRow} ${styles.receiptTotal}`}><span>Total</span><span>$39.20</span></div>
            <div className={styles.receiptRule} /><small>EXPENSE SPLIT</small>
            <div className={styles.personShare}><span>AM</span><b>Alex</b><strong>$16.12</strong></div><div className={styles.personShare}><span>SK</span><b>Sam</b><strong>$11.54</strong></div><div className={styles.personShare}><span>JT</span><b>Jordan</b><strong>$11.54</strong></div>
          </div>
        </article>
      </section>

      <section className={styles.groupsSection} id="groups">
        <div className={styles.groupsHeading}><p className={styles.sectionTag}>Nomi fits the group you make</p><h2>Weekly shop or one big night—start with the people.</h2></div>
        <div className={styles.useCaseGrid}>{useCases.map((item) => <article key={item.title} className={`${styles.useCase} ${styles[item.accent]}`}><span>{item.number}</span><div className={styles.groupArt} aria-hidden="true"><i /><i /><i /></div><h3>{item.title}</h3><p>{item.copy}</p></article>)}</div>
      </section>

      <section className={styles.controlSection}>
        <div className={styles.controlIntro}><BrandMark size={40} /><p className={styles.sectionTag}>You stay in control</p><h2>Nomi does the organizing. Your group makes the decisions.</h2></div>
        <div className={styles.controlGrid}>
          <article><span>01</span><h3>No surprise checkout</h3><p>Nomi reviews the cart, payer and totals before an internal order is confirmed.</p></article>
          <article><span>02</span><h3>No mystery math</h3><p>Every share comes from the products, quantities and people attached to that order.</p></article>
          <article><span>03</span><h3>No perfect wording required</h3><p>Correct Nomi naturally when plans change. The latest clear instruction wins.</p></article>
        </div>
      </section>

      <section className={styles.faq} id="faq">
        <div><p className={styles.sectionTag}>The questions groups ask</p><h2>A few useful things to know.</h2><p className={styles.faqAside}>Still wondering about something? <a href="mailto:contact@shopwithnomi.com">Talk to us.</a></p></div>
        <div className={styles.faqList}>{faqs.map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div>
      </section>

      <section className={styles.finalCta}>
        <Image className={styles.finalMark} src="/brand/nomi-mark.svg" alt="Nomi grocery assistant" width={112} height={112} /><p className={styles.sectionTag}>Your next grocery run</p><h2>Less coordinating.<br />More living together.</h2><a href="https://testflight.apple.com/join/yJByNASP" className={styles.lightButton}>Get the iOS beta <ArrowIcon /></a>
      </section>

      <footer className={styles.footer}>
        <Link href="#top" className={styles.footerLogo}><BrandMark /><span>Nomi</span></Link>
        <div className={styles.footerLinks}><div><b>Product</b><Link href="#how">How it works</Link><Link href="#groups">For groups</Link><Link href="#faq">Questions</Link></div><div><b>Get Nomi</b><a href="https://testflight.apple.com/join/yJByNASP">iOS beta</a><a href="mailto:contact@shopwithnomi.com">Contact</a></div></div>
        <div className={styles.footerBottom}><span>© {year} Nomi</span><span>Groceries, handled together.</span></div>
      </footer>
    </main>
  );
}
