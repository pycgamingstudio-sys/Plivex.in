import { ArrowUpRight, Building2, Warehouse, Users, BarChart3, Globe2, Store, Truck, FileText } from "lucide-react";
import { getLang } from "@/lib/i18n";

const groups = [
  [Building2, "access", "Large businesses & enterprises", "Assign responsibilities across departments, review approvals and check who can access sensitive records.", "बड़ी कंपनियाँ और उद्यम", "अलग-अलग विभागों की ज़िम्मेदारी, मंज़ूरी और संवेदनशील रिकॉर्ड की पहुँच तय करें।"],
  [Warehouse, "inventory", "Multi-warehouse operations", "Compare stock across warehouses, track transfers and check what each location can dispatch.", "कई गोदाम वाले कारोबार", "गोदामों का स्टॉक और ट्रांसफ़र देखें। जाँचें कि कौन सा गोदाम कितना माल भेज सकता है।"],
  [Users, "people", "HR & payroll teams", "Review employee records, attendance, leave and pay changes before approving payslips.", "एचआर और पेरोल टीमें", "वेतन पर्ची मंज़ूर करने से पहले कर्मचारी का रिकॉर्ड, हाज़िरी, छुट्टी और वेतन में बदलाव जाँचें।"],
  [BarChart3, "money", "Corporate groups & finance teams", "Review cash flow, reconcile bank entries and compare financial results across entities.", "कंपनी समूह और वित्त टीमें", "नकदी, बैंक मिलान और अलग-अलग कंपनियों के वित्तीय नतीजे देखें।"],
  [Globe2, "insights", "International businesses", "Check invoice currencies and compare reports by region before combining figures.", "अंतरराष्ट्रीय कारोबार", "अलग-अलग देशों की रिपोर्ट जोड़ने से पहले मुद्रा और अवधि जाँचें।"],
  [Truck, "buy", "Manufacturers & distributors", "Match purchase orders to deliveries and flag quantity differences before paying suppliers.", "निर्माता और वितरक", "खरीद ऑर्डर से मिले माल का मिलान करें और भुगतान से पहले अंतर जाँचें।"],
  [Store, "customers", "Retailers, startups & growing teams", "Follow a customer from the first enquiry to the next order, with a clear owner for each follow-up.", "दुकानें, स्टार्टअप और बढ़ती टीमें", "पहली पूछताछ से अगले ऑर्डर तक ग्राहक का रिकॉर्ड रखें और अगली कॉल की ज़िम्मेदारी तय करें।"],
  [FileText, "sell", "Freelancers & small businesses", "Turn a quote into an invoice, record a part payment and see what is still due.", "फ्रीलांसर और छोटे व्यवसाय", "कोटेशन से बिल बनाएँ, आंशिक भुगतान दर्ज करें और बकाया देखें।"]
];

export default function BusinessAudience() {
  const hi = getLang() === "hi";
  return <section id="who" lang={hi ? "hi" : "en"} aria-labelledby="who-title" className="scroll-mt-24 py-8 sm:py-12">
    <p className="text-sm font-bold text-blue-700">{hi ? "Plivex किसके लिए है?" : "Who is Plivex for?"}</p>
    <h2 id="who-title" className="mt-2 max-w-3xl text-3xl font-bold leading-tight text-slate-900 sm:text-4xl">{hi ? "एक व्यक्ति से लेकर पूरी कंपनी तक।" : "From a one-person business to an entire enterprise."}</h2>
    <div className="mt-7 grid gap-x-8 gap-y-2 sm:grid-cols-2">
      {groups.map(([Icon,id,title,description,hTitle,hDesc]) => <a href={"/explore/"+id+"/"} key={id}
        className="group flex items-start gap-3 border-t border-blue-100 py-5 focus-visible:outline-blue-700">
        <span className="rounded-xl bg-blue-50 p-2.5 text-blue-700 group-hover:bg-blue-100"><Icon size={21} aria-hidden="true"/></span>
        <div className="flex-1"><h3 className="font-bold text-slate-900 group-hover:text-blue-700">{hi ? hTitle : title}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-600">{hi ? hDesc : description}</p></div>
        <ArrowUpRight className="mt-1 text-blue-700" size={17} aria-hidden="true"/>
      </a>)}
    </div>
    <p className="text-sm text-slate-600">{hi ? "पेरोल, टैक्स और अन्य सुविधाएँ देश, प्लान और अनुमतियों के अनुसार बदलती हैं।" : "Payroll, tax and other features vary by country, plan and permissions."}</p>
  </section>;
}
