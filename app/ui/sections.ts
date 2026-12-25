export const sections = [
  {slug:"about",en:"About",bn:"পরিচিতি",pages:[
    ["banglacraft","The association","সমিতির পরিচয়"],
    ["presidents-message","President","সভাপতি"],
    ["executive-committee","Board of Directors","পরিচালনা পর্ষদ"],
    ["team","Secretariat","সচিবালয়"],
    ["founding-members","Founding members","প্রতিষ্ঠাতা সদস্য"],
    ["our-feature-plan","Future plans","ভবিষ্যৎ পরিকল্পনা"],
  ]},
  {slug:"membership",en:"Membership",bn:"সদস্যপদ",pages:[
    ["membership","Become a member","সদস্য হোন"],
    ["members-benefit","Member benefits","সদস্যদের সুবিধা"],
    ["all-member-list","Member directory","সদস্য তালিকা"],
    ["exporter-list","Exporter directory","রপ্তানিকারক তালিকা"],
  ]},
  {slug:"services",en:"Services",bn:"সেবাসমূহ",pages:[
    ["export-promotion","Export promotion","রপ্তানি প্রচার"],
    ["#services","Member services","সদস্যসেবা"],
    ["verify","Verify a certificate","সনদ যাচাই"],
    ["fair-and-exhibition","Fairs and exhibitions","মেলা ও প্রদর্শনী"],
    ["training-and-workshop","Training and workshops","প্রশিক্ষণ ও কর্মশালা"],
  ]},
  {slug:"craft-sector",en:"Craft sector",bn:"হস্তশিল্প খাত",pages:[
    ["sector-data-hs-code","Sector data and HS codes","খাতের তথ্য ও এইচএস কোড"],
    ["export-data","Export data","রপ্তানি তথ্য"],
    ["market-information","Market information","বাজারের তথ্য"],
    ["export-readiness-tool","Export readiness guide","রপ্তানি প্রস্তুতি"],
  ]},
];
export function publicPath(slug:string) {
  return ["membership","verify","#services"].includes(slug) ? "/"+slug : "/association/"+slug;
}
