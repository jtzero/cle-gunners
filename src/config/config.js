const usePageAnalytics = (() => {
  if (process.env.NODE_ENV === "production") {
    console.log("Page Analytics is enabled");
    return true;
  } else {
    console.log("Page Analytics is disabled");
    return false;
  }
})();
export default {
  usePageAnalytics: usePageAnalytics,
  site: {
    title: "Cleveland Arsenal|Cleveland Gooners",
    favicon: "/images/favicon.png",
    logo: "",
    logo_width: "",
    logo_height: "",
    logo_text: "Cleveland Arsenal",
  },
  settings: {
    summary_length: 140,
    weekStartsOn: 4,
  },

  metadata: {
    meta_author: "jtzero",
    meta_image: "/images/arsenal-guardian.jpg",
    meta_description: "Cleveland Arsenal",
    meta_keywords: [
      "Cleveland Arsenal Supporters",
      "Arsenal FC",
      "Premier League",
      "soccer",
      "football",
      "Gunners",
      "Cleveland, Ohio",
      "The Land",
      "Gooners",
      "Cleveland Arsenal",
      "Cleveland Premier League",
    ],
  },
};
