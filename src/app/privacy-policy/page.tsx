import type { Metadata } from 'next';
import Link from 'next/link';
import { LogoMark } from '@/components/brand/Logo';

export const metadata: Metadata = {
  title: 'Privacy Policy – Calderys Traceable',
  description: 'Privacy Policy for the Calderys Traceable warehouse material traceability application.',
};

const h2Class = 'mt-8 border-t border-slate-200 pt-6 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl';
const h3Class = 'mt-5 text-base font-semibold text-slate-900 sm:text-lg';
const pClass = 'mt-3 text-sm leading-relaxed text-slate-700 sm:text-base sm:leading-7';
const ulClass = 'mt-3 list-disc space-y-2 pl-6 text-sm leading-relaxed text-slate-700 sm:text-base sm:leading-7';

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <LogoMark size={32} />
            <span className="text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
              Calderys Traceable
            </span>
          </div>
          <Link
            href="/login"
            className="text-sm font-medium text-indigo-600 transition hover:text-indigo-700"
          >
            Sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-card sm:p-10">
          <header className="border-b border-slate-200 pb-6">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Privacy Policy – Calderys Traceable
            </h1>
            <p className="mt-3 text-sm text-slate-600 sm:text-base">
              <strong className="font-semibold text-slate-900">Last updated:</strong> December 4, 2026
            </p>
          </header>

          <p className="mt-6 text-sm leading-relaxed text-slate-700 sm:text-base sm:leading-7">
            This Privacy Policy describes our policies and procedures regarding the collection, use,
            storage, disclosure and protection of information when you use the Calderys Traceable
            application.
          </p>
          <p className={pClass}>
            We use information to provide, maintain and improve the Service. This policy explains
            your privacy rights and how applicable data protection laws may protect you.
          </p>

          <section aria-labelledby="section-1">
            <h2 id="section-1" className={h2Class}>1. Interpretation and Definitions</h2>

            <h3 className={h3Class}>Interpretation</h3>
            <p className={pClass}>
              Words whose initial letters are capitalized have meanings defined below. These
              definitions apply whether the words appear in singular or plural form.
            </p>

            <h3 className={h3Class}>Definitions</h3>
            <p className={pClass}>For the purposes of this Privacy Policy:</p>
            <ul className={ulClass}>
              <li>
                <strong className="font-semibold text-slate-900">Account</strong> means an account
                created or assigned to you to access Calderys Traceable.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Application</strong> refers to
                Calderys Traceable, the mobile and web application provided for warehouse material
                traceability.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Company</strong>{' '}
                {'(referred to as "We", "Us" or "Our")'} refers to the entity responsible for
                providing and operating the Service.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Customer Organization</strong>{' '}
                refers to the organization authorized to use Calderys Traceable for its warehouse
                and business operations.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Device</strong> means a device
                capable of accessing the Service, including a computer, mobile phone or tablet.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Personal Data</strong> means
                information relating to an identified or identifiable individual.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Service</strong> refers to the
                Calderys Traceable application and its associated services.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Service Provider</strong> means a
                third-party organization or individual engaged to support the operation,
                maintenance or delivery of the Service.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">Usage Data</strong> means
                technical information generated through the use of the Service or its
                infrastructure.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">You</strong> means an individual
                accessing or using the Service, including an authorized employee or representative
                of a Customer Organization.
              </li>
            </ul>
          </section>

          <section aria-labelledby="section-2">
            <h2 id="section-2" className={h2Class}>2. Collecting and Using Your Personal Data</h2>

            <h3 className={h3Class}>Types of Information Collected</h3>
            <p className={pClass}>
              Depending on how you use the Application and the permissions granted, we may process
              the following information.
            </p>

            <h3 className={h3Class}>A. Account and Personal Information</h3>
            <p className={pClass}>Information associated with your application account may include:</p>
            <ul className={ulClass}>
              <li>First and last name, where provided.</li>
              <li>Username or account identifier.</li>
              <li>Email address, where provided.</li>
              <li>Organization and assigned user role.</li>
              <li>Authentication and account-session information.</li>
            </ul>
            <p className={pClass}>
              This information is used to authenticate authorized users and provide access to the
              appropriate application functionality.
            </p>

            <h3 className={h3Class}>B. Warehouse and Operational Information</h3>
            <p className={pClass}>
              The Application supports warehouse material traceability and may process:
            </p>
            <ul className={ulClass}>
              <li>Material and package identification information.</li>
              <li>QR codes and barcodes.</li>
              <li>Goods receipt and gate-entry records.</li>
              <li>Unloading and receiving information.</li>
              <li>Quality-control and laboratory records.</li>
              <li>Inventory and storage information.</li>
              <li>Material issuing and transaction records.</li>
              <li>Operational reports and related documentation.</li>
            </ul>
            <p className={pClass}>
              Some operational records may contain information associated with individual users
              performing warehouse activities.
            </p>

            <h3 className={h3Class}>C. Uploaded Documents and Attachments</h3>
            <p className={pClass}>
              Users may upload documents, photographs, certificates, laboratory reports and other
              attachments when using supported application features.
            </p>
            <p className={pClass}>
              These files are processed to support receiving, quality-control, laboratory and
              warehouse operations.
            </p>

            <h3 className={h3Class}>D. Camera and Scanning Information</h3>
            <p className={pClass}>
              Calderys Traceable may request access to your device camera to scan QR codes and
              barcodes associated with warehouse materials and packages.
            </p>
            <p className={pClass}>
              Camera access is used to provide scanning functionality. Camera frames are processed
              through the {'application\'s'} scanning interface.
            </p>
            <p className={pClass}>
              Users may separately choose to upload photographs or documents through supported
              features.
            </p>
            <p className={pClass}>
              You can manage camera permissions through your device settings.
            </p>

            <h3 className={h3Class}>E. Technical and Usage Information</h3>
            <p className={pClass}>
              When you access the Service, technical information may be processed as part of normal
              application operation and security, including:
            </p>
            <ul className={ulClass}>
              <li>Internet Protocol (IP) address, where recorded by the service infrastructure.</li>
              <li>Browser and operating-system information, where available.</li>
              <li>Application access timestamps.</li>
              <li>Authentication and session events.</li>
              <li>Technical error and diagnostic information, where generated.</li>
            </ul>
          </section>

          <section aria-labelledby="section-3">
            <h2 id="section-3" className={h2Class}>3. Use of Your Personal Data</h2>
            <p className={pClass}>We may process information for the following purposes:</p>
            <ul className={ulClass}>
              <li>
                <strong className="font-semibold text-slate-900">
                  To provide and maintain the Service:
                </strong>{' '}
                Supporting application functionality and reliable operation.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">To manage user accounts:</strong>{' '}
                Authenticating users and managing their assigned access permissions.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">
                  To support warehouse operations:
                </strong>{' '}
                Processing material receipts, scanning, unloading, quality-control, inventory and
                issuing activities.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">
                  To maintain operational records:
                </strong>{' '}
                Supporting traceability, reporting and audit requirements.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">
                  To provide technical support:
                </strong>{' '}
                Investigating errors, responding to support requests and resolving technical
                problems.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">To maintain security:</strong>{' '}
                Protecting accounts, application infrastructure and operational information.
              </li>
              <li>
                <strong className="font-semibold text-slate-900">
                  To comply with legal obligations:
                </strong>{' '}
                Meeting applicable legal, regulatory and contractual requirements.
              </li>
            </ul>
          </section>

          <section aria-labelledby="section-4">
            <h2 id="section-4" className={h2Class}>4. Sharing and Disclosure of Information</h2>
            <p className={pClass}>
              Information may be made available in the following circumstances:
            </p>

            <h3 className={h3Class}>With Customer Organizations</h3>
            <p className={pClass}>
              Authorized administrators and personnel of the relevant Customer Organization may
              access operational records and user information according to their assigned roles and
              business responsibilities.
            </p>

            <h3 className={h3Class}>With Service Providers</h3>
            <p className={pClass}>
              We may use authorized service providers to support application hosting, infrastructure,
              maintenance, security and other services necessary for the operation of the
              Application.
            </p>
            <p className={pClass}>
              Such providers may process information only as necessary to provide their contracted
              services.
            </p>

            <h3 className={h3Class}>For Legal Requirements</h3>
            <p className={pClass}>
              We may disclose information when required by applicable law, legal proceedings or
              valid requests from competent public authorities.
            </p>

            <h3 className={h3Class}>For Business Transactions</h3>
            <p className={pClass}>
              Information may be transferred as part of a merger, acquisition, restructuring or
              transfer of business assets, subject to applicable legal requirements.
            </p>

            <h3 className={h3Class}>With Your Consent</h3>
            <p className={pClass}>
              We may disclose information for other purposes where appropriate consent or another
              lawful basis has been obtained.
            </p>
            <p className={pClass}>
              We do not sell {"users'"} personal information to advertisers.
            </p>
          </section>

          <section aria-labelledby="section-5">
            <h2 id="section-5" className={h2Class}>5. Retention of Personal Data</h2>
            <p className={pClass}>
              We retain information only for as long as reasonably necessary for the purposes
              described in this Privacy Policy, subject to applicable legal, contractual and
              operational requirements.
            </p>
            <p className={pClass}>
              Different categories of information may have different retention periods.
            </p>
            <p className={pClass}>
              Account information, uploaded documents, warehouse transactions and audit records may
              be retained according to applicable Customer Organization requirements and relevant
              legal obligations.
            </p>
            <p className={pClass}>
              Information may be retained for longer periods where necessary to:
            </p>
            <ul className={ulClass}>
              <li>Comply with legal or regulatory obligations.</li>
              <li>Resolve disputes.</li>
              <li>Maintain required business and audit records.</li>
              <li>Establish, exercise or defend legal claims.</li>
              <li>Protect the security and integrity of the Service.</li>
            </ul>
            <p className={pClass}>
              Specific retention periods should be determined by the applicable organizational and
              contractual policies.
            </p>
          </section>

          <section aria-labelledby="section-6">
            <h2 id="section-6" className={h2Class}>6. Transfer of Personal Data</h2>
            <p className={pClass}>
              Information may be processed and stored on infrastructure operated by us or our
              authorized service providers.
            </p>
            <p className={pClass}>
              Depending on the infrastructure and service providers used, information may be
              processed in locations outside your state, country or jurisdiction.
            </p>
            <p className={pClass}>
              Where applicable, reasonable safeguards will be implemented for such transfers in
              accordance with applicable data protection requirements.
            </p>
          </section>

          <section aria-labelledby="section-7">
            <h2 id="section-7" className={h2Class}>
              7. Requests to Access, Correct or Delete Personal Data
            </h2>
            <p className={pClass}>
              You may contact us to request access to, correction of or deletion of personal
              information associated with your use of the Service.
            </p>
            <p className={pClass}>
              Requests may be subject to identity verification, organizational authorization,
              applicable legal obligations and business-record retention requirements.
            </p>
            <p className={pClass}>
              Certain warehouse transaction records and audit records may need to be retained even
              when an individual account is deactivated.
            </p>
            <p className={pClass}>
              Please use the contact information provided in the Contact Us section to submit a
              privacy-related request.
            </p>
          </section>

          <section aria-labelledby="section-8">
            <h2 id="section-8" className={h2Class}>8. Security of Personal Data</h2>
            <p className={pClass}>Protecting information is important to us.</p>
            <p className={pClass}>
              We use reasonable technical and organizational measures designed to protect
              information against unauthorized access, alteration, disclosure or destruction.
            </p>
            <p className={pClass}>These measures include:</p>
            <ul className={ulClass}>
              <li>Secure HTTPS communication.</li>
              <li>User authentication and access controls.</li>
              <li>Role-based application permissions.</li>
              <li>Appropriate protection of application and operational records.</li>
            </ul>
            <p className={pClass}>
              However, no method of electronic transmission or storage can be guaranteed to be
              completely secure.
            </p>
          </section>

          <section aria-labelledby="section-9">
            <h2 id="section-9" className={h2Class}>{"9. Children's Privacy"}</h2>
            <p className={pClass}>
              Calderys Traceable is a business and enterprise application intended for authorized
              personnel involved in warehouse and organizational operations.
            </p>
            <p className={pClass}>
              The Service is not designed or directed toward children, and we do not knowingly
              design the Service to collect personal information from children.
            </p>
          </section>

          <section aria-labelledby="section-10">
            <h2 id="section-10" className={h2Class}>10. Third-Party Websites and Services</h2>
            <p className={pClass}>
              The Service or related communications may contain links to third-party websites or
              services.
            </p>
            <p className={pClass}>
              We do not control the privacy practices of third-party websites. We encourage users to
              review the applicable privacy policies of those services.
            </p>
          </section>

          <section aria-labelledby="section-11">
            <h2 id="section-11" className={h2Class}>11. Changes to This Privacy Policy</h2>
            <p className={pClass}>
              We may update this Privacy Policy from time to time to reflect changes in application
              functionality, business practices or applicable legal requirements.
            </p>
            <p className={pClass}>
              The updated policy will be published on the official website with a revised{' '}
              {'"Last updated"'} date.
            </p>
            <p className={pClass}>Users are encouraged to review this page periodically.</p>
          </section>

          <section aria-labelledby="section-12">
            <h2 id="section-12" className={h2Class}>12. Contact Us</h2>
            <p className={pClass}>
              If you have questions, concerns or requests regarding this Privacy Policy or the
              processing of information through Calderys Traceable, you may contact us:
            </p>
            <p className={pClass}>
              <strong className="font-semibold text-slate-900">Website:</strong>{' '}
              <a
                href="https://diracai.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-700"
              >
                https://diracai.com/
              </a>
            </p>
            <p className={pClass}>
              <strong className="font-semibold text-slate-900">Contact page:</strong>{' '}
              <a
                href="https://diracai.com/contact"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-700"
              >
                https://diracai.com/contact
              </a>
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
