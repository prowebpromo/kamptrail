/* Optional beta measurement activates only in an independently verified release. */
(function(win){
  'use strict';
  const VERSION='2.60.5';
  // The v3 key marks the disclosure that added page views and the referring
  // site. A choice saved under the older, narrower disclosure is not reused.
  const STORAGE_KEY='kt_optional_analytics_choice_v3',RETIRED_KEYS=['kt_optional_analytics_choice_v2'];
  if(!win.KampTrailAnalyticsBootstrap)return;
  try{for(const key of RETIRED_KEYS)win.localStorage.removeItem(key);}catch{/* A blocked store holds no reusable choice either. */}
  // Pages without the settings panel read the saved choice only. The controls
  // mount in a detached element, so nothing is drawn and no choice can be made there.
  const container=win.document.getElementById('kt-analytics-choice')||win.document.createElement('div');
  container.dataset.version=VERSION;
  win.KampTrailAnalytics=win.KampTrailAnalyticsBootstrap.mount({container,release:{enabled:true,loadGoogleTag:true,automaticCollectionReviewed:true,pageViews:true},consent:{storageKey:STORAGE_KEY,introText:'You can allow Google Analytics to measure how KampTrail is used so we can improve the beta. It records the KampTrail pages you view, the website that sent you here, the referral article path, map mode and actions such as searches, marker views, saved stops, installation and feedback submission. It does not send your search text, precise location, trip notes, saved-stop identifiers or feedback text. Google receives technical connection information when analytics is allowed. Analytics cookies last up to 60 days. Declining does not affect the map or your saved stops. Your choice applies to every KampTrail page in this browser. Boondock or Bust asks separately.'}});
})(window);
