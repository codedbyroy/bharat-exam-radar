export const upscDetailUrl = 'https://www.upsc.gov.in/active-examinations/civil-services-examination-2027/';

// The active index links here for the notification date, download, and application link.
export const upscDetail = `<header><a href="https://upsconline.nic.in/">Apply Online</a></header>
  <main>
    <p>Examination Notice No: 05/2027-CSE</p><h1>Civil Services Examination 2027</h1>
    <div><p>Date of Notification</p><p>5 Jan 2027</p></div>
    <div><p>Date of Commencement of Examination</p><p>23 May 2027</p></div>
    <div><p>Last date for submission of Application</p><p>26 Jan 2027, 06:00 PM</p></div>
    <section><h2>Download Notification</h2>
      <a href="https://cms.upsc.gov.in/notices/cse.pdf">Notification</a>
      <a href="https://www.freejobalert.com/articles/civil-services">Apply Online</a>
      <a href="https://upsconline.nic.in/examinations/civil-services">Apply Online</a>
    </section>
    <section><h3>Documents &amp; Downloads</h3><a href="/notices/other.pdf">View</a></section>
  </main>`;

// The government search HTML can contain the filter UI and placeholder counts only.
// The browser populates jobs separately. The HTTP sync should fall back to cached jobs.
export const ncsShell = `<app-root><main><label>JOBS IN GOVERNMENT SECTOR<input type="checkbox" checked></label>
  <h5>0 Job Posts and 0 Vacancies</h5><a href="/job-listing?isGovernmentJob=true">Jobs in Government sector</a>
  <button>Login/Signup</button></main></app-root>`;

export const officialNotices = {
  upsc: `<main>
    <h1>Active Examinations</h1>
    <a href="${upscDetailUrl}">
      <h3>Civil Services Examination 2027</h3>
      <div>Examination Notice No. <span>05/2027-CSE</span></div>
      <div>Date of Commencement of Examination <span>23 May 2027</span></div>
      <div>Last date for submission of Application <span>25 Jan 2027, 06:00 PM</span></div>
    </a>
    <table><tr><th>Examination Name</th><th>Examination Notice No.</th><th>Date of Commencement of Examination</th><th>Last date for submission of Application</th></tr>
      <tr><td><a href="${upscDetailUrl}">Civil Services Examination 2027</a></td><td>05/2027-CSE</td><td>23 May 2027</td><td>25 Jan 2027, 06:00 PM</td></tr>
    </table>
    <a href="https://example.org/active-examinations/invalid/">Unapproved Examination Last date for submission of Application 26 Jan 2027</a>
    <a href="/active-examinations/closed/">Closed Examination Last date for submission of Application 19 Dec 2026</a>
  </main>`,
  ssc: `<article class="notice-card">
    <h3>SSC Combined Graduate Level Examination 2027</h3><time>New 20.12.2026</time>
    <span data-application-start>10.01.2027</span><span data-application-close>31.01.2027</span><span data-exam-date>15.03.2027</span>
    <a href="/api/attachment/uploads/masterData/NoticeBoards/cgl.pdf">Notice</a>
    <a href="https://ssc.gov.in.example.test/apply/cgl">Apply Online</a>
    <a href="/candidate-portal/apply/cgl">Apply Online</a>
  </article>
  <article class="notice-card"><h3>SSC Tentative Examination Calendar</h3><time>20.12.2026</time>
    <a href="/api/attachment/uploads/masterData/NoticeBoards/calendar.pdf">Notice</a></article>`,
  ibps: `<main>
    <a href="https://ibpsreg.ibps.in/crppo27/index.php">IBPS Probationary Officers 09-Jan-2027 29-Jan-2027</a>
    <a href="https://ibpsreg.ibps.in/manit27/index.php"><div>MANIT</div><div>Recruitment of Group B and C Non-Teaching Positions</div><div>09-Jan-2027</div><div>29-Jan-2027</div></a>
    <a href="https://ibpsreg.ibps.in/sbi27/index.php"><div>SBI</div><div>Recruitment of Specialist Cadre Officers</div><div>09-Jan-2027</div><div>29-Jan-2027</div></a>
    <a href="https://ibpsreg.ibps.in/crppo27/register.php">IBPS Call Letter 09-Jan-2027 29-Jan-2027</a>
  </main>`,
  ncs: `<article class="job-card">
    <h3>ISRO Technical Assistant Recruitment</h3><span class="company-name">ISRO</span>
    <p>Number of Openings: 1,240</p><p>Posted on: 05/12/2026</p>
    <p>Application start date: 03/01/2027</p><p>Last date to apply: 25/01/2027</p>
    <a href="/job-listing/applying?id=420">Apply Now</a>
  </article>
  <article class="job-card"><h3>N/A</h3><a href="/job-listing/applying?id=421">Apply Now</a></article>`,
  employmentNews: `<table>
    <tr><th>Organisation</th><th>Post</th><th>Method of Appointment</th><th>Last Date</th></tr>
    <tr><td>DRDO</td><td>Technical Officer <a href="https://www.drdo.gov.in/notices/officer.pdf">Notification</a></td>
      <td>Direct recruitment</td><td>21 January 2027</td></tr>
    <tr><td>ISRO</td><td>Scientist</td><td>Direct recruitment</td><td>29 January 2027</td></tr>
    <tr><td>ISRO</td><td>Engineer</td><td>Direct recruitment</td><td>30 January 2027</td></tr>
    <tr><td>DRDO</td><td>Staff</td><td>Internal promotion</td><td>25 January 2027</td></tr>
  </table>`,
};

export const helperNotice = `<a href="/ssc-cgl/">SSC Combined Graduate Level Examination 2027 - 120 Vacancies</a>`;
