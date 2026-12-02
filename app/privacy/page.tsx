import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy | The Mentor School" };

export default function PrivacyPolicy() {
  return <main className="min-h-screen bg-[#080d21] px-5 py-12 text-slate-200 sm:py-20">
    <article className="mx-auto max-w-3xl rounded-2xl border border-violet-300/20 bg-[#111831] p-6 shadow-xl sm:p-12">
      <Link href="/" className="text-sm font-semibold text-violet-300 hover:text-white">← The Mentor School</Link>
      <h1 className="mt-7 text-3xl font-bold text-white sm:text-4xl">Privacy Policy</h1>
      <p className="mt-3 text-slate-400">The Mentor School and HAZA-SMS · Last updated 27 October 2026</p>
      <div className="mt-10 space-y-8 leading-7 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-white [&_p+p]:mt-3">
        <section><h2>About this policy</h2><p>This policy explains how The Mentor School uses information in its website and HAZA-SMS school management system. Schools using HAZA-SMS manage their own school records and may provide additional notices about their practices.</p></section>
        <section><h2>Information handled</h2><p>Depending on the services used, information may include student and guardian names and contact details, admissions and enrollment information, academic records, attendance, fees and payments, staff records, account details, communications, and files submitted to the school. The system also records activity and security information needed to operate and administer the service.</p><p>WhatsApp communication may include phone numbers, consent preferences, messages and message delivery status. Student records can include information about children and are handled for educational and school administration purposes.</p></section>
        <section><h2>How information is used</h2><p>Information is used to provide educational services, administer admissions, attendance, classes, assessments and accounts, communicate with families and staff, support users, and maintain the security and operation of the system.</p></section>
        <section><h2>WhatsApp communication</h2><p>When a school enables WhatsApp, it may use the WhatsApp Business Platform to send school-related messages and receive replies. The school records communication preferences and can update them when a recipient opts out. Contact the school to change your WhatsApp communication preference. Meta processes information in connection with WhatsApp under its own policies.</p></section>
        <section><h2>Sharing and service providers</h2><p>Information may be accessible to school personnel according to their responsibilities and may be processed by service providers that support hosting, communications, or other enabled features. WhatsApp messages are processed through Meta. Information may also be disclosed where required by applicable law or to address security and legal matters.</p></section>
        <section><h2>Retention and security</h2><p>Records are retained for school operations, administrative needs and applicable legal requirements. Retention varies by record and the school’s obligations. The system uses access controls and other security measures; no online service can guarantee absolute security.</p></section>
        <section><h2>Access, correction and deletion requests</h2><p>Students, parents and guardians, staff, and other individuals may contact the school to request access to, correction of, or deletion of their information, or to ask about WhatsApp preferences. The school will review requests, verify identity where appropriate, and consider applicable obligations to retain records. A deletion request does not automatically remove records that must be retained.</p></section>
        <section><h2>Contact</h2><p>The Mentor School<br />1 KM, Chak No. 557/E.B Road, Adda Machiwal, Vehari, Punjab, Pakistan<br /><a className="text-violet-300 underline" href="mailto:thementorschool.info@gmail.com">thementorschool.info@gmail.com</a><br /><a className="text-violet-300 underline" href="tel:+923010763122">0301 0763122</a></p></section>
        <section><h2>Changes to this policy</h2><p>The school may update this policy as its services and practices change. The date above shows when this page was last updated.</p></section>
      </div>
    </article>
  </main>;
}
