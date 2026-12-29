import type { ReactNode } from 'react';
import { Bullets, Fields, H, N, Note, P, See, Shot, Steps, UI } from './parts';
import {
  ContentFlow,
  ConversionFlow,
  HealthFlow,
  PriceFlow,
  RedirectFlow,
  RedirectStatusLegend,
  RolesMap,
  SitemapFlow,
  WebinarFlow,
} from './diagrams';

/**
 * Who may read an article. It follows the same rules as the sidebar, so a
 * person only sees help for the sections they can open.
 *  all      every signed-in user
 *  content  admin, assistant, editor (BPP Books, Payments)
 *  webinars content managers and tutors
 *  ops      admin and analyst (Tracking, Google Conversions, Health check, Logs, Sitemap)
 *  admin    admin only
 */
export type HelpAccess = 'all' | 'content' | 'webinars' | 'ops' | 'migration' | 'admin';

export type HelpArticle = {
  id: string;
  group: string;
  title: string;
  summary: string;
  /** Where the section lives in the Vault, for the "Open" button. */
  path?: string;
  access: HelpAccess;
  /** Extra words people might search for. */
  keywords: string;
  body: () => ReactNode;
};

export const HELP_GROUPS = [
  'Getting started',
  'Website content',
  'Courses and prices',
  'Payments and sales',
  'Students and marketing',
  'Site health and settings',
];

export const HELP_ARTICLES: HelpArticle[] = [
  // ───────────────────────────── Getting started
  {
    id: 'overview',
    group: 'Getting started',
    title: 'Welcome to the Vault',
    summary: 'What the Vault does, how it connects to the website, and who can see what.',
    access: 'all',
    keywords: 'introduction start roles access permissions sidebar menu',
    body: () => (
      <>
        <P>
          The Vault is where the VLS team runs the website. It holds course prices, redirects, the sitemap, webinars, books,
          payments and the reports on sales and traffic. The website (vls-online.com) reads from the Vault, and from
          Storyblok for page content.
        </P>
        <H>The main systems</H>
        <Fields
          rows={[
            ['Storyblok', 'Page content: course pages, blog posts, landing pages. Publishing a page there is what puts it on the website.'],
            ['Vault', 'Prices, redirects, sitemap on/off, webinars, books, payment links and reports.'],
            ['Zenler', 'The school where students study. Content Migration makes the HTML pasted into Zenler pages.'],
            ['Stripe and PayPal', 'Take payments. Sales, Students and Google Conversions read from these orders.'],
            ['Cloudflare', 'Sits in front of the website. Redirects and the page cache live here.'],
          ]}
        />
        <H>Who sees what</H>
        <P>
          The sidebar only shows the sections your access level allows. Admins see everything. Help only lists articles
          for the sections you can open.
        </P>
        <RolesMap />
        <Note kind="tip">
          Use the search box at the top of Help to find a task, for example “redirect”, “price” or “sitemap”. Each article
          has an <UI>Open in the Vault</UI> button that takes you to that part of the Vault.
        </Note>
        <H>Reading the screenshots</H>
        <P>
          Screenshots have red numbered markers, like <N n={1} /> <N n={2} />. The numbers in the steps below each picture
          point to the same places on screen. Click a screenshot to enlarge it. Figures, names and emails are blurred
          on purpose.
        </P>
      </>
    ),
  },
  {
    id: 'common-tasks',
    group: 'Getting started',
    title: 'Common tasks: quick answers',
    summary: 'Short answers to the questions the team asks most often.',
    access: 'all',
    keywords: 'faq how do i change url price not updating page missing google old link 404',
    body: () => (
      <>
        <H>I changed a price but the website still shows the old one</H>
        <P>
          Prices are read live, so a new price shows on the next page view. Regional prices from Evendeals are kept for
          up to 15 minutes. If the old price is still there after that, purge the page in <See id="cache">Settings → Cache</See>.
        </P>
        <H>How do I change a course page URL?</H>
        <Steps>
          <li>Rename the page slug in Storyblok and publish it.</li>
          <li>In the Vault, open <UI>Courses</UI> and click <UI>Sync Storyblok Url</UI> (see <See id="courses">Courses</See>).</li>
          <li>Add a 301 redirect from the old path to the new one (see <See id="redirects">Redirects</See>).</li>
        </Steps>
        <Note kind="warn">Never change a course URL only in the Vault. Storyblok is the source of truth and the Vault copies from it.</Note>
        <H>A new page is missing from Google</H>
        <P>
          Check <See id="sitemap">Settings → Sitemap</See>: the page should be listed and set to <UI>On</UI>. If it is Off,
          turn it On. Google reads the sitemap on its own schedule, often within a few days.
        </P>
        <H>An old link gives “page not found”</H>
        <P>
          Add a redirect from the old link to the best matching live page and publish it to production. See{' '}
          <See id="redirects">Redirects</See>.
        </P>
        <H>The website looks out of date after a change</H>
        <P>
          Purge the page, or the whole site, in <See id="cache">Settings → Cache</See>.
        </P>
        <H>A student needs a special price</H>
        <P>
          Use <See id="payments">Payments → Single course Discount</See> for one course at a discount, or
          <UI>Customer Payment Form</UI> for any amount.
        </P>
      </>
    ),
  },

  // ───────────────────────────── Website content
  {
    id: 'content-migration',
    group: 'Website content',
    title: 'Content Migration (Zenler pages)',
    summary: 'Edit the header, footer and school pages, then copy the HTML into Zenler.',
    path: '/content-migration',
    access: 'migration',
    keywords: 'header footer zenler html school dashboard logged out home page school v2 dashboard 2 generate publish copy',
    body: () => (
      <>
        <P>
          Zenler (the school) can’t read the website’s design directly. Content Migration builds the HTML for the
          Zenler pages, so the school looks like the website. Each tab is one Zenler page or part of a page.
        </P>
        <ContentFlow />
        <Fields
          rows={[
            ['Global Header/Footer', 'The top bar and footer used on every Zenler page. Has Header and Footer sub-tabs.'],
            ['School dashboard', 'The body of the student dashboard at /dashboard in Zenler.'],
            ['Logged out page', 'What a visitor sees on the school before signing in.'],
            ['Home page', 'The school home page.'],
            ['School V2, Dashboard 2', 'Newer versions of the school pages, being prepared.'],
          ]}
        />
        <H>Change the header or footer</H>
        <Shot src="header" alt="Global Header/Footer tab with Save, Publish and Generate HTML buttons" />
        <Steps>
          <li>Open <UI>Global Header/Footer</UI> <N n={1} />. Pick <UI>Header</UI> or <UI>Footer</UI> <N n={2} />.</li>
          <li>Change the fields: links, logo, titles, colours. Leave a label or URL empty to leave that link out.</li>
          <li>Click <UI>Save</UI> <N n={3} /> to keep your changes in the Vault.</li>
          <li>
            Click <UI>Publish</UI> <N n={4} /> to push them to Zenler. Once the code is pasted into Zenler, later changes go
            live this way without pasting again.
          </li>
          <li>
            Only for the first set-up, or if the layout changed: click <UI>Generate HTML</UI> <N n={5} />, open the{' '}
            <UI>HTML</UI> tab on the right, copy it and paste it into Zenler.
          </li>
        </Steps>
        <H>School pages</H>
        <Shot src="school-page" alt="School dashboard tab with a preview and a Copy HTML button" />
        <Steps>
          <li>Open the tab for the page, for example <UI>School dashboard</UI>.</li>
          <li>Check the <UI>Preview</UI>. A sample student is shown; real students see their own courses.</li>
          <li>Click <UI>Copy HTML</UI> and paste it into the matching Zenler page. The header and footer are not included: they come from Global Header/Footer.</li>
        </Steps>
        <Note kind="warn">
          Paste the whole HTML block exactly as copied. Editing it by hand inside Zenler can break the page.
        </Note>
      </>
    ),
  },
  {
    id: 'books',
    group: 'Website content',
    title: 'BPP Books',
    summary: 'Add and edit books, set the discount ribbon, change the order on the website.',
    path: '/books',
    access: 'content',
    keywords: 'bpp books ebook bundle practice kit discount ribbon order upload template image',
    body: () => (
      <>
        <P>
          This list is what the website’s BPP Books section shows. The order here is the order on the website.
        </P>
        <Shot src="books" alt="Book collection with discount percentage, New book, Upload and the Edit Book panel" />
        <H>Set the discount ribbon</H>
        <Steps>
          <li>Type a number in <UI>BPP book discount percentage</UI> <N n={1} /> and click <UI>Save</UI>.</li>
          <li>The ribbon (for example “35% off”) shows on every book cover. Leave it blank to hide the ribbon. Book prices don’t change.</li>
        </Steps>
        <H>Add a book</H>
        <Steps>
          <li>Click <UI>+ New book</UI> <N n={2} />.</li>
          <li>Fill in the title, description, image, quantity, price and discounted price.</li>
          <li>Optionally link it to one course with <UI>Course</UI>. Each course can be linked to only one book.</li>
          <li>Make sure <UI>Display on website</UI> <N n={4} /> is ticked, then click <UI>Save changes</UI> <N n={5} />.</li>
        </Steps>
        <H>Add many books at once</H>
        <Steps>
          <li>Click <UI>Download template</UI> and fill in one row per book.</li>
          <li>Click <UI>Upload</UI> <N n={3} /> and choose the file.</li>
        </Steps>
        <H>Change the order or hide a book</H>
        <Bullets>
          <li>Drag a row by its handle to move it. The order saves on its own (“Order saved”).</li>
          <li>To hide a book without deleting it, untick <UI>Display on website</UI> and save.</li>
        </Bullets>
        <Note>Book discount codes are managed in <See id="payments">Payments → Book Discount Codes</See>.</Note>
      </>
    ),
  },
  {
    id: 'webinars',
    group: 'Website content',
    title: 'Webinars',
    summary: 'Create a webinar, publish its page, and manage registrations.',
    path: '/webinars',
    access: 'webinars',
    keywords: 'webinar zoom live session registration host tutor recording publish draft',
    body: () => (
      <>
        <WebinarFlow />
        <Shot src="webinars" alt="Webinars list with New webinar button and Registrations tab" />
        <P>
          The list shows <UI>Upcoming</UI>, <UI>Drafts</UI>, <UI>Past</UI> and <UI>All</UI> webinars. The cards at the
          top count upcoming sessions, drafts, registrations for upcoming sessions <N n={2} /> and published recordings.
        </P>
        <H>Create a webinar</H>
        <Shot src="webinar-edit" alt="New webinar form with Basics, Date and time, Visibility and Publish" />
        <Steps>
          <li>Click <UI>+ New webinar</UI> <N n={1} />.</li>
          <li>
            Fill in <UI>Title</UI>, <UI>Qualification</UI> and <UI>Paper / topic</UI>. Pick a <UI>Host</UI>: the name,
            bio and photo come from the tutor’s profile in <See id="tutors">Tutors</See>.
          </li>
          <li>Check the <UI>Page URL</UI> and write a <UI>Short summary</UI> for the webinars list.</li>
          <li>Set the <UI>Date</UI>, <UI>Start time</UI>, <UI>Duration</UI> and <UI>Timezone</UI>. Students see the time in their own time zone.</li>
          <li>Optional: tick <UI>Feature as “Next live session”</UI>, or <UI>Hide from the list</UI> to share it by link only.</li>
          <li>Click <UI>Save draft</UI> to keep working, or <UI>Publish</UI> to put the public page live.</li>
        </Steps>
        <H>Registrations</H>
        <Steps>
          <li>Open the <UI>Registrations</UI> tab <N n={3} /> and pick a webinar.</li>
          <li>See who signed up, message registrants, or add someone by hand. Seat limits and closing times don’t apply when you add someone yourself.</li>
        </Steps>
        <Note>Registering on the website also registers the student in Zoom and sends the joining emails.</Note>
      </>
    ),
  },
  {
    id: 'tutors',
    group: 'Website content',
    title: 'Tutors',
    summary: 'Tutor profiles used on webinar pages, and the courses each tutor teaches.',
    path: '/tutors',
    access: 'admin',
    keywords: 'tutor profile bio photo commission subjects assigned courses host',
    body: () => (
      <>
        <Shot src="tutors" alt="Add tutor form with name, email, qualification, bio and assigned courses" />
        <Steps>
          <li>Fill in <UI>Name</UI>, <UI>Email</UI>, <UI>Role / designation</UI>, <UI>Initials</UI> and <UI>Photo URL</UI>.</li>
          <li>Choose a <UI>Qualification</UI>, then tick the <UI>Subjects</UI> they teach.</li>
          <li>Write a short <UI>Bio</UI>. It shows on webinar pages they host.</li>
          <li>Tick the <UI>Assigned courses</UI> and click <UI>Add tutor</UI>.</li>
        </Steps>
        <Note>
          To give a tutor their own Vault login for webinars, add them in <See id="users">Settings → Users</See> with the
          Tutor access level.
        </Note>
      </>
    ),
  },

  // ───────────────────────────── Courses and prices
  {
    id: 'courses',
    group: 'Courses and prices',
    title: 'Courses',
    summary: 'The course list, course URLs from Storyblok, and what shows in menus and banners.',
    path: '/courses',
    access: 'admin',
    keywords: 'course list zenler id storyblok url slug sync export import upsell navigation banner enabled qualification level option dropdown',
    body: () => (
      <>
        <Shot src="courses" alt="Courses tab with Export, Import and Sync Storyblok Url" />
        <H>Course URLs</H>
        <P>
          Storyblok is the source of truth for course page URLs. <UI>Sync Storyblok Url</UI> <N n={3} /> copies each
          Storyblok course page path into the Vault.
        </P>
        <Steps>
          <li>To change a URL, rename the slug in Storyblok and publish.</li>
          <li>Click <UI>Sync Storyblok Url</UI> <N n={3} />.</li>
          <li>Add a 301 redirect for the old path. See <See id="redirects">Redirects</See>.</li>
        </Steps>
        <H>Update many courses at once</H>
        <Steps>
          <li>Click <UI>Export</UI> <N n={1} />. The workbook has the Zenler course id, title and URL.</li>
          <li>Fill in missing titles or URLs. Leave a cell blank to keep the current value.</li>
          <li>Click <UI>Import</UI> <N n={2} /> and choose the same file. Rows are matched by Zenler course id.</li>
        </Steps>
        <Note kind="warn">Saving a course URL here stores it in the Vault only. It never changes the live Storyblok slug.</Note>
        <H>The course table</H>
        <Fields
          rows={[
            ['Sort', 'Drag, or use the arrows, to set the order in lists.'],
            ['Enabled', 'The course can be shown and sold on the website.'],
            ['Enable in Banner', 'The course can appear in the discount banner.'],
            ['Show in Navigation', 'The course appears in the website menu.'],
            ['Qualification, Level, Course Option', 'Used for filters and the course finder. Edit the choices under Dropdown Values.'],
            ['UpSell Courses', 'Courses suggested alongside this one.'],
            ['Save', 'Each row has its own Save button.'],
          ]}
        />
      </>
    ),
  },
  {
    id: 'course-prices',
    group: 'Courses and prices',
    title: 'Set the price of a course',
    summary: 'Add, change and remove course prices, and choose the default price.',
    path: '/courses?tab=prices',
    access: 'admin',
    keywords: 'price prices pricing cost usd discount final default duration stripe evendeals ppp regional manage prices bulk upload template export import',
    body: () => (
      <>
        <P>
          Each course can have several prices, one for each length of access (for example 4 months, 6 months, 12 months).
          One of them is the <strong>default</strong>: the price shown first on the course page.
        </P>
        <PriceFlow />
        <H>Find the course</H>
        <Shot src="prices-list" alt="Prices tab with search and Manage Prices buttons" />
        <Steps>
          <li>Open <UI>Courses</UI> → <UI>Prices</UI>.</li>
          <li>Search by course title, slug or Zenler ID <N n={3} />.</li>
          <li>Click <UI>Manage Prices</UI> <N n={4} /> on the course.</li>
        </Steps>
        <Note kind="warn">
          A yellow box lists courses with no default price. Those courses show no price on the website, so give each one a
          default.
        </Note>
        <H>Add a price</H>
        <Shot src="manage-prices" alt="Manage Prices form with an example: 200 USD at 25% off is 150 USD for 180 days" caption="Example: a 200 USD list price with 25% off gives a final price of 150 USD for 180 days." />
        <Steps>
          <li>Type a <UI>Price name</UI> <N n={1} />, for example “Six months access”. Optionally add a <UI>Price subtitle</UI>.</li>
          <li>Enter the <UI>List price (USD)</UI> <N n={2} />.</li>
          <li>Enter a <UI>Discount (%)</UI> <N n={3} /> if there is one. <UI>Final price</UI> <N n={4} /> works itself out; you can’t type in it.</li>
          <li>Enter the <UI>Duration (Days)</UI> <N n={5} />: how long the student keeps access, for example 120, 180 or 365.</li>
          <li>Pick the <UI>Evendeals</UI> product <N n={6} />. It sets the regional discount for that price.</li>
          <li>Leave <UI>Active</UI> ticked. Tick <UI>Default</UI> <N n={7} /> if this should be the main price.</li>
          <li>Click <UI>Add price</UI> <N n={8} />.</li>
        </Steps>
        <H>Change or remove a price</H>
        <Bullets>
          <li><UI>Edit</UI> <N n={9} /> opens the price in the form above. Change it and save.</li>
          <li><UI>Set default</UI> makes that price the main one.</li>
          <li><UI>Deactivate</UI> hides the price from the website without deleting it. Old orders keep working.</li>
        </Bullets>
        <H>Change many prices at once</H>
        <Steps>
          <li>Click <UI>Export data</UI> <N n={1} /> (on the course list) to download every price.</li>
          <li>Edit the file and use <UI>Import data</UI> <N n={2} /> to upload the changes.</li>
          <li>For new prices, <UI>Download Template</UI>, fill it in, then <UI>Bulk Upload Prices</UI>.</li>
        </Steps>
        <Note>
          All prices are in US dollars. Regional discounts by country are applied by Evendeals on top of the final price.
          The <UI>Geo Pricing</UI> tab is no longer used.
        </Note>
        <Note kind="tip">
          Exam session labels such as “March 2027” come from <See id="price-rules">Prices configuration</See>, not from the
          price name.
        </Note>
      </>
    ),
  },
  {
    id: 'price-rules',
    group: 'Courses and prices',
    title: 'Prices configuration (exam sessions)',
    summary: 'Rules per qualification: which durations you sell, exam months and the cutoff day.',
    path: '/courses?tab=configuration',
    access: 'admin',
    keywords: 'prices configuration rules qualification exam months session sitting cutoff duration days subscription open allowlist acca cima',
    body: () => (
      <>
        <P>
          A rule tells the website how to label prices for a qualification. For exam-based qualifications like ACCA, a
          price is shown as an exam sitting (“June 2027”) instead of “180 days”. The sitting moves forward on its own when
          the cutoff day passes.
        </P>
        <Shot src="price-config" alt="Prices configuration rule for ACCA with offer type, durations, exam months and course allowlist" />
        <Steps>
          <li>Tick <UI>Active</UI> <N n={1} /> so the rule is used.</li>
          <li>
            Choose the <UI>Offer type</UI> <N n={2} />: <strong>Exam sessions</strong> (labels by sitting) or{' '}
            <strong>Open / subscription</strong> (labels by duration).
          </li>
          <li>Pick the <UI>Qualification</UI> <N n={3} />.</li>
          <li>Type the <UI>Duration days</UI> <N n={4} /> you sell, for example “90, 180”. They must match the durations on the course prices.</li>
          <li>Set the <UI>Cutoff day</UI>. With two prices, a sitting closes on this day of the month before. For example, 5 closes December on 5 November.</li>
          <li>Click the <UI>Exam months</UI> <N n={5} />, for example Mar, Jun, Sep, Dec.</li>
          <li>
            Optional: tick courses in the <UI>Course allowlist</UI> <N n={6} /> to use sitting labels only for those.
            Leave it empty to apply to every course in the qualification.
          </li>
          <li>Click <UI>Preview</UI> <N n={7} /> to check the labels, then <UI>Save offer rules</UI> at the bottom.</li>
        </Steps>
        <Note>With three or more prices, the nearest sitting stays on sale until the 1st of its month.</Note>
      </>
    ),
  },

  // ───────────────────────────── Payments and sales
  {
    id: 'payments',
    group: 'Payments and sales',
    title: 'Payments: payment links, discounts and banners',
    summary: 'Email a payment link, give one student a discount, run banners and book codes.',
    path: '/payments',
    access: 'content',
    keywords: 'payment link custom offer stripe discount coupon banner countdown book discount codes single course resit',
    body: () => (
      <>
        <H id="payform">Customer Payment Form</H>
        <P>Charge a student any amount in USD. The student gets an email with a Stripe link.</P>
        <Shot src="payform" alt="Customer Payment Form" />
        <Steps>
          <li>Enter the student’s first name, last name and email.</li>
          <li>Pick a <UI>Course</UI> to give access after payment, or leave it on “No course” and write a <UI>Description</UI> (for example a resit fee). No course access is given then.</li>
          <li>Enter the <UI>Price (USD)</UI> and the <UI>Reason for discount</UI> (kept for admins only).</li>
          <li>Click <UI>Create offer &amp; email student</UI>.</li>
        </Steps>
        <H id="single">Single course Discount</H>
        <P>Send one student a discounted payment link for one course. The link expires after 14 days.</P>
        <Shot src="single" alt="Single course Discount form and list of sent links" />
        <Steps>
          <li>Enter the student’s name, email and country, and pick the course.</li>
          <li>Choose the discount type and amount, then click <UI>Send payment link</UI>.</li>
          <li>The table below shows each link and whether it was paid, is waiting or has expired.</li>
        </Steps>
        <H id="banners">Banner Discounts</H>
        <P>Sticky countdown banners shown on the school (Zenler) pages, for example “Save 10% with code SP10”.</P>
        <Shot src="banners" alt="Banner Discounts with banner list and preview" />
        <Steps>
          <li>Pick a banner on the left, or click <UI>+ New</UI>.</li>
          <li>Change the text, coupon code and end time. Check the <UI>Preview</UI>.</li>
          <li>First time only: click <UI>Save &amp; Generate HTML</UI> and paste the inject code once into Zenler.</li>
          <li>After that, click <UI>Publish Banner</UI> to push changes live without pasting again.</li>
        </Steps>
        <H id="book-codes">Book Discount Codes</H>
        <Shot src="bookcodes" alt="Book Discount Codes with book selector" />
        <Steps>
          <li>Choose a <UI>Book</UI>, then <UI>Edit selected book</UI>.</li>
          <li>Use <UI>+ Add row</UI> or <UI>Upload CSV</UI> to add codes, then <UI>Save codes</UI>.</li>
          <li>Used codes are marked yellow, with the customer email and Stripe session.</li>
        </Steps>
      </>
    ),
  },
  {
    id: 'sales',
    group: 'Payments and sales',
    title: 'Sales',
    summary: 'Revenue dashboard, every transaction, and downloadable reports.',
    path: '/sales',
    access: 'admin',
    keywords: 'sales revenue gross net refunds orders dashboard transactions reports export csv stripe paypal fees group by course day month revenue report session sitting duration subscription length',
    body: () => (
      <>
        <H>Dashboard</H>
        <Shot src="sales" alt="Sales dashboard with period buttons, totals and charts (figures blurred)" />
        <Bullets>
          <li>Pick a period at the top (<UI>Today</UI>, <UI>This month</UI>, <UI>Custom…</UI>). Tick <UI>Compare</UI> to see the change against the period before (for <UI>This month</UI>, the same days last month).</li>
          <li>The cards show gross sales, net earnings, orders, average order, refunds and new students.</li>
          <li><strong>From gross to net</strong> shows where the money went: refunds and Stripe/PayPal fees.</li>
          <li>Below are top products, sales by country and by category. <UI>Export CSV</UI> downloads the period.</li>
          <li>
            With <UI>Compare</UI> ticked, every line in From gross to net, each product, country and category also shows
            ▲ or ▼ against the earlier period. Green is good news (for refunds and fees, going down is green). Hover over it for the earlier amount.
          </li>
        </Bullets>
        <Note>All figures are in US dollars. Test (sandbox) checkouts are left out.</Note>
        <H>Transactions</H>
        <Shot src="sales-transactions" alt="Transactions list with filters (figures blurred)" />
        <P>Every order, with filters for period, category, status and payment provider. Search by name, email, course or payment id.</P>
        <H id="session-column">The Session column</H>
        <P>
          The <UI>Session</UI> column in Reports and its CSV download, the <UI>Session</UI> line when you open an order in Transactions,
          and the text after the course in the dashboard’s recent orders all show what the student bought:
        </P>
        <Bullets>
          <li><strong>Session courses</strong> show the exam sitting, for example <UI>March 27</UI>, <UI>June 27</UI> or <UI>December 26</UI>.</li>
          <li><strong>Subscription courses</strong> show how long access lasts, for example <UI>4 months</UI>, <UI>6 months</UI> or <UI>1 year</UI>.</li>
          <li><strong>Payment orders</strong> without a course show their reason, for example a resit fee.</li>
          <li>A dash (—) means the sale has no sitting or length saved, which is common for older sales.</li>
        </Bullets>
        <H id="reports">Reports</H>
        <P>Revenue for any period, for all courses or only the ones you pick, totalled by course, by day or by month.</P>
        <Shot src="sales-reports" alt="Reports with range, course, group by and the revenue table (figures blurred)" />
        <Steps>
          <li>Pick a <UI>Range</UI> (for example <UI>This month</UI> or <UI>This year</UI>), or set your own <UI>Start date</UI> and <UI>End date</UI>.</li>
          <li>Under <UI>Course</UI>, tick one or more courses. Leave it empty for all courses.</li>
          <li>Choose <UI>Group by</UI>: <UI>Course</UI>, <UI>Day</UI> or <UI>Month</UI>.</li>
          <li>Click <UI>Run report</UI>.</li>
          <li>The table shows the number of sales, total sales, Stripe/PayPal fees and net for each row. Click a number of sales to see those sales.</li>
          <li><UI>Export summary (CSV)</UI> downloads the table as a spreadsheet.</li>
        </Steps>
        <H id="reports-compare">Comparing with the period before</H>
        <Bullets>
          <li>
            With <UI>Compare with the period before</UI> ticked, Gross and Net show ▲ or ▼ against the earlier period,
            and the table gets a <UI>Change</UI> column on total sales. Hover over a change for the earlier sales and amount.
          </li>
          <li>
            The earlier period: for this month, the same days last month; for one day, the day before; for up to a week,
            the week before; for this year, the same days last year; otherwise the same number of days just before.
          </li>
          <li>
            Each course is compared with the same course. Each day is compared with the matching day (5 Dec with 5 Nov),
            and each month with the month the same distance back. The course and search filters apply to both periods.
          </li>
          <li><UI>All time</UI> has nothing before it, so it shows no change.</li>
        </Bullets>
        <H>Picking courses</H>
        <Shot src="sales-reports-courses" alt="Course list with a search box and tick boxes (figures blurred)" />
        <Bullets>
          <li>The list holds every course. Type in <UI>Search courses</UI> to find one quickly.</li>
          <li>Picked courses show as tags in the box. Click <UI>×</UI> on a tag to remove it, or <UI>All courses</UI> to clear them all.</li>
          <li>Payment orders without a course (for example a resit fee) are under <UI>Payment orders (no course)</UI>.</li>
        </Bullets>
        <H>Comparing several courses</H>
        <P>When you pick two or more courses and group by <UI>Day</UI> or <UI>Month</UI>, each day or month gets one row per course, with a <UI>Course</UI> column.</P>
        <Shot src="sales-reports-by-course" alt="Three courses picked, grouped by month: one row per course in each month (figures blurred)" />
        <Steps>
          <li>Tick two or more courses, for example ACCA AFM, ACCA SBR and ACCA FM (F9).</li>
          <li>Set <UI>Group by</UI> to <UI>Month</UI> (or <UI>Day</UI>) and click <UI>Run report</UI>.</li>
          <li>A <UI>Course</UI> column appears, and each month has one row per course with its own number of sales, total, fees and net. The <UI>Total</UI> row adds them all up.</li>
          <li>Click a course’s number of sales to see only the students who bought that course in that month.</li>
          <li>Every course you picked gets a row, even with no sales, so you see <UI>0</UI> instead of a missing row. <UI>Group by Course</UI> works the same way.</li>
        </Steps>
        <Shot src="sales-reports-by-course-detail" alt="The sales for ACCA SBR in December 2026 after clicking its number (names and figures blurred)" />
        <Bullets>
          <li>The row you clicked is highlighted, and the list below is headed with the month and course, for example <UI>Sales: December 2026 · ACCA SBR - Strategic Business Reporting (7)</UI>.</li>
          <li><UI>Export sales (CSV)</UI> then downloads just those students. <UI>Show all sales</UI> goes back to the whole report.</li>
          <li><UI>Export summary (CSV)</UI> includes the <UI>Course</UI> column.</li>
        </Bullets>
        <H>Seeing the sales behind a number</H>
        <Shot src="sales-reports-detail" alt="The sales for one month, with Show all sales and Export sales (figures blurred)" />
        <Bullets>
          <li>After you click a number, the list below shows only those sales, for example the 2 sales on 24 Dec 2026.</li>
          <li><UI>Show all sales</UI> goes back to every sale in the report.</li>
          <li><UI>Export sales (CSV)</UI> downloads the sales in the list, with date, customer, course, amount paid, fee and net.</li>
          <li>You can still assign a tutor or refund a sale from this list.</li>
        </Bullets>
        <Note>Totals are in US dollars. Refunded sales are not counted. Days follow UK time. The email, course, country or session box narrows the report further.</Note>
      </>
    ),
  },

  // ───────────────────────────── Students and marketing
  {
    id: 'students',
    group: 'Students and marketing',
    title: 'Students',
    summary: 'Find a student, their courses and purchases, and manage exam results.',
    path: '/students',
    access: 'admin',
    keywords: 'students learners zenler enrolments exam status passed awaiting result email active students sync',
    body: () => (
      <>
        <Shot src="students" alt="Students list with filters (names blurred)" />
        <Bullets>
          <li>Search by name or email, or filter by course, exam status, course access, newsletter or refunds.</li>
          <li>Click a student to see their courses and set their exam status. From there you can send the exam-result emails (Passed / Awaiting result).</li>
          <li><UI>Email exam links (course)</UI> sends the exam-result link to everyone on a course.</li>
          <li><UI>Export CSV</UI> downloads the filtered list.</li>
        </Bullets>
        <H>Keeping the list up to date</H>
        <Fields
          rows={[
            ['Sync learners', 'Fetch new students from Zenler.'],
            ['Resync learners', 'Start the student sync again from page 1.'],
            ['Continue enrollments', 'Link Zenler course enrolments to students.'],
            ['Resync enrollments', 'Restart the enrolment sync from the first course.'],
          ]}
        />
        <H>Active Students</H>
        <Shot src="active-students" alt="Active Students list (names blurred)" />
        <P>Students with current access, the course, enrolment date, duration and validity. <UI>Sync from Zenler</UI> refreshes it; <UI>Download Excel</UI> exports it.</P>
      </>
    ),
  },
  {
    id: 'tracking',
    group: 'Students and marketing',
    title: 'Tracking',
    summary: 'Visits by channel and campaign, visitor paths, analytics, A/B tests and failed payments.',
    path: '/tracking',
    access: 'ops',
    keywords: 'tracking visits traffic channel campaign utm google ads meta organic path analytics experiment ab test split failed payments',
    body: () => (
      <>
        <Shot src="tracking" alt="Tracking visits chart and channels (figures blurred)" />
        <Fields
          rows={[
            ['Visits', 'One person a day. Total, unique and returning visits, by channel (Google Ads, Meta, Direct, Organic search, Referral) and by campaign. Tick a channel to draw its line.'],
            ['Path', 'The pages each visitor went through. Page score shows how often a session does not end on that page: 100 means nobody left there without paying.'],
            ['Analytics', 'Paid enrolments by channel, campaign and landing page.'],
            ['Experiment A/B', 'Split visitors to an entry URL between two or more page versions, and compare paid orders.'],
            ['Failed Payments', 'Checkouts where the payment failed. You can resend the reminder email.'],
          ]}
        />
        <H>Run an A/B test</H>
        <Steps>
          <li>Open <UI>Experiment A/B</UI> and click <UI>New test</UI>.</li>
          <li>Give it a <UI>Name</UI> and an <UI>Entry URL</UI>, for example /acca.</li>
          <li>Add a page URL for each version and its share of traffic. The shares must add up to 100.</li>
          <li>Click <UI>Save draft</UI>, then <UI>Activate</UI>. New visitors to the entry URL are split; each keeps the version they first saw.</li>
          <li>Results (paid orders per version) show under the test. Click <UI>End</UI> to stop the split.</li>
        </Steps>
        <Note>Channel and campaign come from the address the visitor opened (for example its utm tags or Google click id).</Note>
      </>
    ),
  },
  {
    id: 'google-conversions',
    group: 'Students and marketing',
    title: 'Google Conversions',
    summary: 'Paid orders sent to Google Ads so it can learn which ads bring sales.',
    path: '/google-conversions',
    access: 'ops',
    keywords: 'google ads conversion gclid upload offline retry run due uploads',
    body: () => (
      <>
        <ConversionFlow />
        <Shot src="gconv" alt="Google Conversions list (details blurred)" />
        <Bullets>
          <li>Each paid order that came from a Google ad is listed with its status.</li>
          <li>Orders wait about 7 hours before upload. <UI>Run due uploads</UI> sends any that are ready now.</li>
          <li>If an upload failed, use <UI>Retry</UI> on that row.</li>
        </Bullets>
      </>
    ),
  },

  // ───────────────────────────── Site health and settings
  {
    id: 'redirects',
    group: 'Site health and settings',
    title: 'Set up a redirect',
    summary: 'Send visitors from an old URL to a new one, test on staging, publish to production.',
    path: '/settings?tab=redirects',
    access: 'admin',
    keywords: 'redirect 301 302 old url new url moved page cloudflare bulk csv upload publish staging production disable',
    body: () => (
      <>
        <P>
          A redirect sends anyone who opens an old URL to a new one. Use it when you rename or remove a page, so old links
          and Google results keep working. Redirects run in Cloudflare, before the website.
        </P>
        <RedirectFlow />
        <H>Add one redirect</H>
        <Shot src="redirect-add" alt="Add a redirect form, filled in with an example" />
        <Steps>
          <li>Open <UI>Settings</UI> → <UI>Redirects</UI>.</li>
          <li>
            <UI>Old URL</UI> <N n={1} />: the address people use now, for example <code>/old-course-name</code>. A path
            is enough.
          </li>
          <li>
            <UI>Redirect URL</UI> <N n={2} />: where they should land, for example <code>/courses/new-course-name</code>.
            A path starting with / stays on the same site, so on staging it goes to staging.
          </li>
          <li>
            <UI>Redirect type</UI> <N n={3} />: choose <strong>301 permanent</strong> for a page that has moved for good
            (almost always). Choose <strong>302 temporary</strong> only if the old page will come back.
          </li>
          <li><UI>Pass query string</UI> <N n={4} />: keep this ticked so tracking tags such as ?utm_source=… are kept.</li>
          <li>
            <UI>After saving</UI> <N n={5} />: <em>Don’t publish yet</em>, <em>Publish to staging</em>, or{' '}
            <em>Publish to production (and staging)</em>.
          </li>
          <li>Click <UI>Add redirect</UI> <N n={6} />.</li>
        </Steps>
        <Note kind="tip">
          Not sure? Publish to staging first, open the old URL on staging.vls-online.com to check it, then publish to
          production from the status menu.
        </Note>
        <H>Status colours</H>
        <RedirectStatusLegend />
        <H>Find, publish, edit or turn off a redirect</H>
        <Shot src="redirect-list" alt="Redirect list with search, status filters and the status menu open" />
        <Steps>
          <li>Search by old or new URL <N n={1} />, or filter by status <N n={2} />.</li>
          <li>
            Click a row’s status <N n={3} /> to open its menu: <UI>Publish to staging</UI>, <UI>Publish to production</UI>,{' '}
            <UI>Remove from production</UI> or <UI>Disable</UI>.
          </li>
          <li>Click <UI>Edit</UI> <N n={4} /> to change the URLs or type, or <UI>Delete</UI> to remove it.</li>
          <li>Tick several rows to publish or disable them together.</li>
        </Steps>
        <H>Upload many redirects</H>
        <Shot src="redirect-bulk" alt="Download template, Bulk upload CSV, Download all and Import from Cloudflare buttons" />
        <Steps>
          <li>Click <UI>Download template</UI> <N n={1} />.</li>
          <li>
            Fill in one row per redirect. The columns are <code>old_url, redirect_url, redirect_type, pass_query_string</code>,
            for example <code>/old-page,/new-page,301,yes</code>.
          </li>
          <li>Click <UI>Bulk upload CSV</UI> <N n={2} /> and choose the file. A row whose old URL already exists replaces that redirect.</li>
          <li>Publish the new rows to staging or production.</li>
        </Steps>
        <Bullets>
          <li><UI>Download all</UI> <N n={3} /> saves every redirect as a CSV file, useful as a backup.</li>
          <li><UI>Import from Cloudflare</UI> <N n={4} /> brings in redirects that were added directly in Cloudflare.</li>
        </Bullets>
        <Note kind="warn">
          Don’t redirect a page to itself or to another redirect (a chain). Point every old URL straight at the final page.
        </Note>
      </>
    ),
  },
  {
    id: 'sitemap',
    group: 'Site health and settings',
    title: 'Publish pages in the sitemap',
    summary: 'How pages get into sitemap.xml, how to turn one on or off, and how to check the XML.',
    path: '/settings?tab=sitemap',
    access: 'ops',
    keywords: 'sitemap xml google seo index storyblok publish webhook on off tracking name analytics page title sync',
    body: () => (
      <>
        <P>
          The sitemap is the list of pages Google is told about. You don’t usually need to do anything: publishing a page
          in Storyblok adds it, and unpublishing removes it.
        </P>
        <SitemapFlow />
        <H>Check a page is in the sitemap</H>
        <Shot src="sitemap" alt="Sitemap page with Sync from Storyblok, filters, On/Off toggles and tracking names" />
        <Steps>
          <li>Open <UI>Settings</UI> → <UI>Sitemap</UI>. The cards show how many site pages, courses and blog posts are on.</li>
          <li>Search by path, title or Storyblok slug <N n={4} />, or filter by <UI>Group</UI> <N n={2} /> and <UI>Status</UI> <N n={3} />.</li>
          <li><UI>On</UI> <N n={5} /> means the page is in sitemap.xml. <UI>Off</UI> means it is left out.</li>
        </Steps>
        <H>Add a page that is missing</H>
        <Steps>
          <li>Make sure the page is published in Storyblok and is not in the <em>drafts</em> or <em>component-library</em> folder.</li>
          <li>Click <UI>Sync from Storyblok</UI> <N n={1} /> to fetch all published pages.</li>
          <li>Find the page and click <UI>Off</UI> to turn it <UI>On</UI> if needed.</li>
        </Steps>
        <H>Keep a page out of the sitemap</H>
        <P>
          Click <UI>On</UI> to switch it to <UI>Off</UI>. It stays Off even when the page is published again, until
          someone turns it back On. Use this for thank-you pages, test pages and private landing pages.
        </P>
        <H>Tracking name</H>
        <P>
          The <UI>Tracking name</UI> <N n={6} /> is the page title sent to Analytics, for example <code>vls:blog:[slug]</code>.
          It is not written into the sitemap. Edit it and click outside the box to save. Then purge that page in{' '}
          <See id="cache">Cache</See> so the website sends the new name.
        </P>
        <H>Preview the XML</H>
        <Shot src="sitemap-preview" alt="Preview XML with base URL and Open buttons" />
        <Steps>
          <li>Type the site address in the base URL box <N n={1} />, for example https://staging.vls-online.com.</li>
          <li>Click <UI>Open Index</UI>, <UI>Open Pages</UI>, <UI>Open Courses</UI> <N n={2} /> or <UI>Open Blog</UI> to see the XML.</li>
        </Steps>
        <Note>
          Every URL that is On is also checked hourly by the <See id="health-check">Health check</See>.
        </Note>
      </>
    ),
  },
  {
    id: 'cache',
    group: 'Site health and settings',
    title: 'Clear the website cache',
    summary: 'Make the website show your latest change straight away.',
    path: '/settings?tab=cache',
    access: 'admin',
    keywords: 'cache purge clear refresh cloudflare old content stale staging production',
    body: () => (
      <>
        <P>
          The website keeps copies of pages so they load fast. After a change, a page may show the old version for a
          while. Purging removes the copy so the next visitor gets the new one.
        </P>
        <Shot src="cache" alt="Site cache with environment, Purge entire site and one page" />
        <Steps>
          <li>Pick the <UI>Environment</UI> <N n={1} />: staging, production or both.</li>
          <li>
            To clear one page, type its path in <UI>One page</UI> <N n={3} />, for example /about-acca, and click{' '}
            <UI>Purge this page</UI>. Use this first.
          </li>
          <li>To clear everything, click <UI>Purge entire site</UI> <N n={2} />.</li>
        </Steps>
        <Note kind="warn">
          Purging the whole site on production makes pages slower for a few minutes while they are rebuilt. Prefer one
          page when you can.
        </Note>
      </>
    ),
  },
  {
    id: 'health-check',
    group: 'Site health and settings',
    title: 'Health check',
    summary: 'Every sitemap URL is checked hourly; broken pages turn red and send one email.',
    path: '/health-check',
    access: 'ops',
    keywords: 'health check broken 404 500 error url ping alert email warning status',
    body: () => (
      <>
        <HealthFlow />
        <Shot src="health" alt="Health check with Broken, Checking again, Warning and OK counts" />
        <Bullets>
          <li>The counts at the top show <UI>Broken</UI>, <UI>Checking again</UI>, <UI>Warning</UI>, <UI>OK</UI> and <UI>Not checked yet</UI>. Click <UI>Show</UI> to list only one kind.</li>
          <li>A broken URL sends one alert email. Fix the page, add a <See id="redirects">redirect</See>, or turn it Off in the <See id="sitemap">sitemap</See>.</li>
          <li><UI>Check all now</UI> runs the check straight away. The page refreshes every 30 seconds.</li>
        </Bullets>
      </>
    ),
  },
  {
    id: 'logs',
    group: 'Site health and settings',
    title: 'Logs',
    summary: 'Errors and warnings from the Vault and the website.',
    path: '/settings?tab=logs',
    access: 'ops',
    keywords: 'logs errors warnings system problems debug',
    body: () => (
      <>
        <Shot src="logs" alt="System logs with level filter and search" />
        <Bullets>
          <li>Filter by <UI>Level</UI> (error, warning, info) or search by area, message or URL. Click <UI>Refresh</UI> for the latest.</li>
          <li><UI>Show details</UI> opens the technical detail. Send it to the developer when you report a problem.</li>
        </Bullets>
      </>
    ),
  },
  {
    id: 'users',
    group: 'Site health and settings',
    title: 'Users and access',
    summary: 'Add Vault users, choose their access level, block or remove them.',
    path: '/settings?tab=users',
    access: 'admin',
    keywords: 'users access roles admin assistant analyst tutor read only add remove block password login',
    body: () => (
      <>
        <Shot src="users" alt="User Management with Add user form (user list blurred)" />
        <Steps>
          <li>Fill in <UI>Username</UI> (their email), <UI>First name</UI>, <UI>Last name</UI> and a <UI>Password</UI>.</li>
          <li>Choose the <UI>Access level</UI>. See the table below.</li>
          <li>Click <UI>+ Add User</UI>. Share the password with them privately.</li>
          <li>In the list you can change a user’s access, block them, or remove them.</li>
        </Steps>
        <Fields
          rows={[
            ['Admin', 'Everything, including prices, sales, students, redirects and users.'],
            ['Assistant', 'Content Migration, BPP Books, Webinars and Payments.'],
            ['Analyst', 'Tracking, Google Conversions, Health check, Logs and Sitemap.'],
            ['Tutor', 'Webinars only.'],
            ['Read', 'Older accounts only: can open Content Migration and nothing else.'],
          ]}
        />
        <RolesMap />
      </>
    ),
  },
];
