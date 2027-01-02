;(function(){
'use strict';
const VERSION = '2.77.0';
const stations = [{"name":"SeaTac","state":"WA","route":"I-5","mile":140,"dir":"NB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/seatac-i-5-northbound","lat":47.271133531,"lon":-122.314556889,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Indian John Hill","state":"WA","route":"I-90","mile":89,"dir":"EB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/indian-john-hill-i-90-eastbound","lat":47.161075015,"lon":-120.849357099,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Indian John Hill","state":"WA","route":"I-90","mile":89,"dir":"WB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/indian-john-hill-i-90-westbound","lat":47.16130429,"lon":-120.842516163,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Gee Creek","state":"WA","route":"I-5","mile":12,"dir":"SB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/gee-creek-i-5-southbound","lat":45.79914722,"lon":-122.6806075,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Smokey Point","state":"WA","route":"I-5","mile":207,"dir":"SB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/smokey-point-i-5-southbound","lat":48.16910774,"lon":-122.19427751,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Smokey Point","state":"WA","route":"I-5","mile":207,"dir":"NB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/smokey-point-i-5-northbound","lat":48.168848575,"lon":-122.188868463,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Gee Creek","state":"WA","route":"I-5","mile":11,"dir":"NB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/gee-creek-i-5-northbound","lat":45.77708028,"lon":-122.6695372,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled December 31"},{"name":"Selah Creek","state":"WA","route":"I-82","mile":22,"dir":"WB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/selah-creek-i-82-westbound","lat":46.697702094,"lon":-120.443368616,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled December 31"},{"name":"Schrag","state":"WA","route":"I-90","mile":198,"dir":"EB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/schrag-i-90-eastbound","lat":47.085086366,"lon":-118.844743038,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Selah Creek","state":"WA","route":"I-82","mile":24,"dir":"EB","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/selah-creek-i-82-eastbound","lat":46.711383463,"lon":-120.415931208,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled last month as of January 1"},{"name":"Prosser","state":"WA","route":"I-82","mile":80,"dir":"BOTH","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/prosser-i-82-multidirectional","lat":46.22097833,"lon":-119.7899517,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled last week as of January 1"},{"name":"Vernita","state":"WA","route":"SR 24","mile":43,"dir":"BOTH","facility":"open","dump":"open","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/vernita-sr-24-multidirectional","lat":46.63804583,"lon":-119.7315339,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled last week as of January 1"},{"name":"Elma","state":"WA","route":"SR 8","mile":2,"dir":"EB","facility":"open","dump":"open","source":"https://apps.wsdot.wa.gov/travel/roads-bridges/rest-areas/elma-sr-8-eastbound","lat":47.018104444,"lon":-123.351503611,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled 2 months ago as of January 1"},{"name":"Winchester","state":"WA","route":"I-90","mile":161,"dir":"EB","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/winchester-i-90-eastbound","lat":47.103407417,"lon":-119.628738736,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Scatter Creek","state":"WA","route":"I-5","mile":90,"dir":"NB","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/scatter-creek-i-5-northbound","lat":46.835349424,"lon":-122.985250064,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Nason Creek","state":"WA","route":"US 2","mile":81,"dir":"BOTH","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/nason-creek-us-2-multidirectional","lat":47.76643639,"lon":-120.7931403,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Hatton Coulee","state":"WA","route":"US 395","mile":61,"dir":"BOTH","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/hatton-coulee-sr-26-us-395-multidirectional","lat":46.794039765,"lon":-118.743104573,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Schrag","state":"WA","route":"I-90","mile":198,"dir":"WB","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/schrag-i-90-westbound","lat":47.087106232,"lon":-118.845271598,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Winchester","state":"WA","route":"I-90","mile":161,"dir":"WB","facility":"closed","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/winchester-i-90-westbound","lat":47.104475235,"lon":-119.617455976,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled 2 days ago as of January 1"},{"name":"Sprague Lake","state":"WA","route":"I-90","mile":241,"dir":"EB","facility":"open","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/sprague-lake-i-90-eastbound","lat":47.28954528,"lon":-118.0343183,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled January 1"},{"name":"Silver Lake","state":"WA","route":"I-5","mile":188,"dir":"SB","facility":"closed","dump":"closed","source":"https://wsdot.wa.gov/travel/roads-bridges/rest-areas/silver-lake-i-5-southbound","lat":47.902451004,"lon":-122.215572895,"kind":"rest","checked":"2027-01-01","season":"","closedMonths":[],"sourceNote":"WSDOT indexed snapshot, crawled 2 weeks ago as of January 1"},{"name":"Danbury","state":"CT","route":"I-84","mile":null,"dir":"EB","facility":"unknown","dump":"listed","source":"https://portal.ct.gov/dot/travel-gateway/roads-and-highways/rest-areas","checked":"2027-01-01","kind":"rest","season":"Year-round listing","closedMonths":[],"exit":2},{"name":"Southington","state":"CT","route":"I-84","mile":null,"dir":"EB","facility":"unknown","dump":"listed","source":"https://portal.ct.gov/dot/travel-gateway/roads-and-highways/rest-areas","checked":"2027-01-01","kind":"rest","season":"Dump season April 30 through November 1","closedMonths":[1,2,3,12],"exit":28,"seasonStart":"04-30","seasonEnd":"11-01"},{"name":"Wallingford","state":"CT","route":"I-91","mile":null,"dir":"SB","facility":"unknown","dump":"listed","source":"https://portal.ct.gov/dot/travel-gateway/roads-and-highways/rest-areas","checked":"2027-01-01","kind":"rest","season":"Dump season April 30 through November 1","closedMonths":[1,2,3,12],"exit":15,"seasonStart":"04-30","seasonEnd":"11-01"},{"name":"Middletown","state":"CT","route":"I-91","mile":null,"dir":"NB","facility":"unknown","dump":"listed","source":"https://portal.ct.gov/dot/travel-gateway/roads-and-highways/rest-areas","checked":"2027-01-01","kind":"rest","season":"Dump season April 30 through November 1","closedMonths":[1,2,3,12],"exit":19,"seasonStart":"04-30","seasonEnd":"11-01"},{"name":"Indian Meadow","state":"OH","route":"Ohio Turnpike","mile":20.8,"dir":"WB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Tiffin River","state":"OH","route":"Ohio Turnpike","mile":20.8,"dir":"EB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Blue Heron","state":"OH","route":"Ohio Turnpike","mile":76.9,"dir":"WB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Wyandot","state":"OH","route":"Ohio Turnpike","mile":76.9,"dir":"EB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Middle Ridge","state":"OH","route":"Ohio Turnpike","mile":139.5,"dir":"WB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Vermilion Valley","state":"OH","route":"Ohio Turnpike","mile":139.5,"dir":"EB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Portage","state":"OH","route":"Ohio Turnpike","mile":197,"dir":"WB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Brady's Leap","state":"OH","route":"Ohio Turnpike","mile":197,"dir":"EB","facility":"unknown","dump":"open","source":"https://www.ohioturnpike.org/travelers/service-plazas/overnight-parking-for-rvs-and-travel-trailers","checked":"2027-01-01","kind":"plaza","season":"Winter 2026–27 notice: fill and rinse water off until spring. Check before travel.","closedMonths":[]},{"name":"Slidell","state":"LA","route":"I-10","mile":270,"dir":"WB","facility":"unknown","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"welcome","season":"","closedMonths":[],"facilitySource":"https://www.crt.state.la.us/tourism/welcome-centers/"},{"name":"Greenwood","state":"LA","route":"I-20","mile":3,"dir":"EB","facility":"unknown","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"welcome","season":"","closedMonths":[],"facilitySource":"https://www.crt.state.la.us/tourism/welcome-centers/"},{"name":"Mound","state":"LA","route":"I-20","mile":184,"dir":"WB","facility":"closed","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"welcome","season":"","closedMonths":[],"facilitySource":"https://www.crt.state.la.us/tourism/welcome-centers/"},{"name":"Grand Prairie","state":"LA","route":"I-49","mile":34,"dir":"BOTH","facility":"unknown","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Kentwood","state":"LA","route":"I-55","mile":65,"dir":"SB","facility":"unknown","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"welcome","season":"","closedMonths":[],"facilitySource":"https://www.crt.state.la.us/tourism/welcome-centers/"},{"name":"Pearl River","state":"LA","route":"I-59","mile":1,"dir":"SB","facility":"unknown","dump":"listed","source":"https://dotd.la.gov/about/office-of-operations/dotd-police/rest-areas","checked":"2027-01-01","kind":"welcome","season":"","closedMonths":[],"facilitySource":"https://www.crt.state.la.us/tourism/welcome-centers/"},{"name":"Quartz Flats","state":"MT","route":"I-90","mile":58,"dir":"EB","facility":"open","dump":"listed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Alberton","state":"MT","route":"I-90","mile":72,"dir":"EB","facility":"open","dump":"listed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Alberton","state":"MT","route":"I-90","mile":73.3,"dir":"WB","facility":"open","dump":"listed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Jefferson City","state":"MT","route":"I-15","mile":178.2,"dir":"SB","facility":"closed","dump":"listed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"Seasonal facility closure. Reopening date unconfirmed.","closedMonths":[]},{"name":"Lost Trail Pass","state":"MT","route":"US 93","mile":0,"dir":"unknown","facility":"closed","dump":"listed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"Seasonal facility closure. Reopening date unconfirmed.","closedMonths":[]},{"name":"Clearwater Junction","state":"MT","route":"MT 200","mile":32,"dir":"unknown","facility":"open","dump":"closed","source":"https://www.mdt.mt.gov/travinfo/restarea.aspx","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Ruleton","state":"KS","route":"I-70","mile":7,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Ruleton","state":"KS","route":"I-70","mile":8,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Colby","state":"KS","route":"I-70","mile":49,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Colby","state":"KS","route":"I-70","mile":49,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Grainfield","state":"KS","route":"I-70","mile":96,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Grainfield","state":"KS","route":"I-70","mile":96,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"WaKeeney","state":"KS","route":"I-70","mile":132,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"WaKeeney","state":"KS","route":"I-70","mile":133,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"West of US 156","state":"KS","route":"I-70","mile":225,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"West of US 156","state":"KS","route":"I-70","mile":225,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Solomon","state":"KS","route":"I-70","mile":264,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Solomon","state":"KS","route":"I-70","mile":264,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"West of K-177","state":"KS","route":"I-70","mile":310,"dir":"EB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"West of K-177","state":"KS","route":"I-70","mile":310,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"North of Sedgwick County line","state":"KS","route":"I-135","mile":23,"dir":"SB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"North of Sedgwick County line","state":"KS","route":"I-135","mile":23,"dir":"NB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"McPherson","state":"KS","route":"I-135","mile":68,"dir":"NB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"McPherson","state":"KS","route":"I-135","mile":68,"dir":"SB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Trading Post","state":"KS","route":"US 69","mile":96,"dir":"NB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"North of Saline County line","state":"KS","route":"US 81","mile":161,"dir":"NB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"North of Saline County line","state":"KS","route":"US 81","mile":161,"dir":"SB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Cherryvale","state":"KS","route":"US 169","mile":26,"dir":"NB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]},{"name":"Beaumont","state":"KS","route":"US 400","mile":320,"dir":"WB","facility":"unknown","dump":"listed","source":"https://assets.simpleviewinc.com/simpleview/image/upload/v1/clients/kansas/Safety_Rest_Areas_in_Kansas_0d88c535-4163-4409-a657-75c17d0d0183.pdf","checked":"2027-01-01","kind":"rest","season":"","closedMonths":[]}];
function blocked(s,date){
  const md=date.slice(5);
  if(s.seasonStart && (md<s.seasonStart || md>s.seasonEnd))return 'Outside dump season';
  if(s.closedMonths.includes(Number(md.slice(0,2))))return 'Seasonal closure';
  if(s.facility==='closed')return 'Facility reported closed';
  if(s.dump==='closed')return 'Dump reported closed';
  return '';
}
function nextStop(s,date,direction){
  const sign={EB:1,NB:1,WB:-1,SB:-1}[direction];
  if(!sign || s.mile==null)return null;
  const distance=x=>sign*(x.mile-s.mile);
  return stations.filter(x=>x.state===s.state && x.route===s.route && x.mile!=null && distance(x)>0 &&
    (x.dir===direction || x.dir==='BOTH') && x.dump==='open' && !blocked(x,date))
    .sort((a,b)=>distance(a)-distance(b))[0]||null;
}
const tankRules=(()=>{
  const H=3600000;
  function parse(hash){
    if(!/^#tank=([0-9.-]+,){2}[0-9.-]+$/.test(hash)||hash.length>60)return null;
    const a=hash.slice(6).split(',');
    return a.every(x=>x==='-'||(/^\d+(\.\d+)?$/.test(x)&&Number(x)<=87600))&&a.some(x=>x!=='-')?a.map(x=>x==='-'?'':x):null;
  }
  function limits(a){
    const h=a.map(x=>x===''?Infinity:Number(x));
    const dump=Math.min(h[1],h[2]),first=Math.min(h[0],dump);
    return {first,dump,water:h[0],label:['Fresh','Gray','Black'].filter((_,i)=>h[i]===first).join(' + ')};
  }
  function segment({region,route,direction,start,end,speed,delay,limit,date,kind}){
    const sign={EB:1,WB:-1,NB:1,SB:-1}[direction];
    if(!(speed>0&&sign*(end-start)>0&&delay>=0&&Number.isFinite(limit)))return [];
    return stations.filter(s=>s.state===region&&s.route===route&&(!kind||kind===s.kind)&&s.mile!=null&&
      (s.dir===direction||(s.dir==='BOTH'&&(['I-82','SR 24','US 2'].includes(route)?['EB','WB']:['NB','SB']).includes(direction)))&&
      s.dump==='open'&&s.facility!=='closed'&&!blocked(s,date)&&sign*(s.mile-start)>0&&sign*(end-s.mile)>=0)
      .map(s=>({s,hours:delay+Math.abs(s.mile-start)/speed})).filter(x=>x.hours<limit).sort((a,b)=>a.hours-b.hours);
  }
  function directionOK(dir,a,b){
    const dx=b[0]-a[0],dy=b[1]-a[1];
    return dir==='BOTH'||({WB:-dx,EB:dx,NB:dy,SB:-dy}[dir]>0);
  }
  function eligible(item,kind){
    const tags=item.tags||{},r=item.review;
    if(!item.categories.includes(kind)||item.beside||r?.status==='closed'||(r&&r.access!=='public')||
      (tags.access&&!['yes','public','permissive'].includes(tags.access))||tags['access:conditional']||tags.sanitary_dump_station==='customers'||tags.sanitary_dump_station==='private'||tags.motor_vehicle==='no'||tags.vehicle==='no'||tags.opening_hours==='closed'||tags.seasonal==='yes')return false;
    return kind==='dump'?r?.access==='public'&&r.status==='listed'&&tags.sanitary_dump_station!=='no':
      tags.drinking_water==='yes'&&['yes','public'].includes(tags.access)&&!/(stock tank|wildlife|wetland)/i.test(item.name||'');
  }
  function install({inner,grid,state,road,dir,type,arrival,panel,draw,record,el,buttonStyle,reset}){
    const box=el('details',inner,'','background:#eef6f3;padding:12px;border-radius:10px;margin:12px 0;color:#16362c');
    grid.after(box);
    el('summary',box,'Plan a stop before a tank limit','cursor:pointer;font-weight:700;padding:6px 0');
    const intro=el('div',box,'Hours remaining from now. Leave unknown tanks blank. Use the state, route, direction and arrival date above for one highway segment, or calculate a road route in Trip and choose Tank stops.','font-size:14px;margin:8px 0');
    const inputs=el('div',box,'',grid.style.cssText);
    function field(name,max,value=''){
      const label=el('label',inputs,name,'font:600 14px/1.4 system-ui;min-width:0');
      const f=el('input',label,'',arrival.style.cssText);
      f.type='number';f.min='0';f.max=String(max);f.step='any';f.value=value;return f;
    }
    const tanks=['Fresh','Gray','Black'].map(n=>field(n+' hours',87600));
    const wait=field('Delay & detour (h)',87600,'0.5'),start=field('Start mile',5000),end=field('End mile',5000),speed=field('Average mph',100,'50');
    const run=el('button',box,'Check tank stops',buttonStyle);run.type='button';
    const result=el('div',box,'','font-size:15px;margin:10px 0');result.setAttribute('aria-live','polite');
    let route=null,revision=0,base=Date.now(),serial=0;
    function invalidate(){serial++;result.replaceChildren();}
    function manual(){route=null;for(const f of [start,end,speed])f.parentNode.hidden=false;run.textContent='Check tank stops';invalidate();}
    grid.addEventListener('change',manual);reset.addEventListener('click',manual);
    inputs.oninput=e=>{invalidate();if(tanks.includes(e.target))base=Date.now();};
    const say=(msg,bold=false)=>el(bold?'strong':'div',result,msg,'display:block;margin-top:7px');
    function source(url){
      if(!/^https:\/\//i.test(url||''))return;
      const a=el('a',result,'Check source','display:inline-block;color:#085d52;text-decoration:underline;padding:7px 0');
      a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=()=>record('source');
    }
    const fmt=h=>new Date(base+h*H).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    run.onclick=async()=>{
      invalidate();const ticket=serial;
      if(tanks.every(f=>!f.value)||[...tanks,wait,...(route?[]:[start,end,speed])].some(f=>!f.validity.valid)||!wait.value)return say('Enter remaining hours for at least one tank and a nonnegative delay within the field limits.');
      const l=limits(tanks.map(f=>f.value)),elapsed=Math.max(0,(Date.now()-base)/H),delay=Number(wait.value);
      record('filter');
      say(l.label+' limit first · '+fmt(l.first)+' (device time)',true);
      for(const [i,f] of tanks.entries())if(f.value)say(['Refill','Dump gray','Dump black'][i]+' by '+fmt(Number(f.value)));
      if(tanks.some(f=>!f.value))say('Blank tanks are excluded. Check those levels separately.');
      if(l.first<=elapsed+delay)return say('No verified stop before the first limit with this delay. Service now or arrange an earlier stop.',true);
      say('Estimate only. Include waiting, overnight stays and detours in the delay. Confirm access, hours, RV fit and current service before leaving.');
      if(!route){
        if(l.water<=l.dump){
          say('No verified fresh fill in this highway list. Check public fill options on a calculated route or confirm a refill before continuing.',true);
          source('https://kamptrail.com/?mode=rv-water');
          if(l.water<l.dump)return;
        }
        if(!state.value||!road.value||!dir.value||!arrival.value||!start.value||!end.value||!(+speed.value>0))return say('Select state, highway, direction and date above. Enter both mile markers and a positive speed.');
        const rows=segment({region:state.value,route:road.value,direction:dir.value,kind:type.value,start:+start.value,end:+end.value,speed:+speed.value,delay,limit:l.dump-elapsed,date:arrival.value});
        const day=new Date(arrival.value+'T00:00:00'),tomorrow=new Date(day);tomorrow.setDate(day.getDate()+1);
        const valid=rows.filter(x=>Math.max(+day,Date.now()+x.hours*H)<Math.min(+tomorrow,base+l.dump*H));
        if(!valid.length)return say('No verified dump stop before the limit on this segment and date. Check direction, mile order and coverage. Arrange service earlier.',true);
        valid.slice(0,2).forEach(({s,hours},i)=>{
          say((i?'Backup':'Primary')+' · '+s.name+' · mile '+s.mile,true);
          say('Allow '+Math.ceil(hours*60)+' min including delay. Dump reported open · Facility '+s.facility+' · Checked '+s.checked+'. Arrival unconfirmed.');
          if(s.season)say(s.season);source(s.source);
        });
        if(valid.length<2)say('No verified backup in this segment.');
        return;
      }
      const trip=route,api=window.KampTrailServices,nav=window.KampTrailRoutes;
      if(revision!==window.KampTrailTrip?.getRevision())return say('Trip changed. Recalculate the road route.');
      const loading=say('Checking the calculated road route…');
      try{
        const kinds=l.water===l.dump?['water','dump']:l.water<l.dump?['water']:['dump'];
        const data=await api.loadRoute(trip.geometry.coordinates,1,{categories:kinds,includeRestricted:false});
        if(ticket!==serial)return;
        loading.remove();
        if(revision!==window.KampTrailTrip?.getRevision())return say('Trip changed. Recalculate the road route.');
        if(data.partial)say('Partial coverage. Some areas could not be checked.');
        const points=trip.geometry.coordinates;
        let first=0,seconds=0;
        const legs=trip.leg_ends.map((last,i)=>{
          const line=points.slice(first,last+1),dur=trip.legs[i].duration,offset=seconds;
          seconds+=dur;first=last;return {line,dur,offset};
        });
        for(const kind of kinds){
          const label=kind==='dump'?'dump':'fresh fill';
          const items=data.items.filter(item=>eligible(item,kind));
          const hits=nav.serviceOrder(items,trip,1,[kind],false,[],data.manifest);
          if(kind==='dump'){
            const near=nav.corridor(trip,0.22);
            for(const station of stations){
              if(station.lat==null||station.dump!=='open'||station.facility!=='open')continue;
              const coordinates=[station.lon,station.lat], match=near(coordinates);
              if(match)hits.push({...match,item:{station,coordinates,name:station.name}});
            }
          }
          const options=[];
          for(const hit of hits){
            if(hit.distance>1)continue;
            const {line,dur,offset}=legs[hit.leg];
            let length=0,best=Infinity,at=0,edge=0;
            for(let i=1;i<line.length;i++){
              const a=line[i-1],b=line[i],len=nav.miles(a,b),d=nav.segmentDistance(hit.item.coordinates,a,b);
              if(d.distance<best){best=d.distance;edge=i;at=length+d.t*len;}
              length+=len;
            }
            if(!length||best>1||(!offset&&!at))continue;
            const hours=delay+(offset+dur*at/length)/3600;
            if(!(hours+elapsed<l.first))continue;
            const station=hit.item.station;
            if(station){
              const from=line[Math.max(0,edge-2)],to=line[Math.min(line.length-1,edge+1)];
              const eta=new Date(Date.now()+hours*H);
              const day=new Date(eta.getTime()-eta.getTimezoneOffset()*60000).toISOString().slice(0,10);
              if(best>0.22||blocked(station,day)||!directionOK(station.dir,from,to))continue;
            }else if(stations.some(s=>s.lat!=null&&nav.miles([s.lon,s.lat],hit.item.coordinates)<0.4))continue;
            if(options.some(o=>nav.miles(o.item.coordinates,hit.item.coordinates)<0.15))continue;
            options.push({item:hit.item,hours,best});
          }
          options.sort((a,b)=>a.hours-b.hours);
          say('No live-verified '+label+' on this route. '+(options.length?'Confirm these candidates before relying on them.':'Arrange service earlier or check another route.'),true);
          options.slice(0,2).forEach(({item,hours,best},i)=>{
            say((i?'Backup':'Primary')+' candidate · '+(item.name||item.tags.name||label),true);
            say('About '+Math.ceil(hours*60)+' min including delay · '+best.toFixed(2)+' mi from route in a straight line. Verify road access from your direction.');
            if(item.station){
              const s=item.station;
              say(s.state+' '+s.route+' '+s.dir+' · mile '+s.mile+' · Dump reported open · Checked '+s.checked+'. Confirm your road and entrance.');source(s.source);return;
            }
            say(api.describe(item,data.manifest));say(item.coordinates.slice().reverse().map(x=>x.toFixed(5)).join(', '));
            source(item.review?.source_url||('https://www.openstreetmap.org/'+item.id.replace(/^osm:/,'').replace(':','/')));
          });
          if(options.length===1)say('No verified backup. Plan an earlier stop.');
        }
        say('Use the highway filters above for agency reports by direction. Changing a filter switches to a single highway segment.');
      }catch(_){if(ticket===serial){loading.remove();say('No verified stop. Route data unavailable. Check the highway list or try again online.');}}
    };
    function open(){box.open=true;draw();if(!panel.open)panel.showModal();panel.scrollTop=0;record('open');}
    window.addEventListener('kamptrail:tankroute',e=>{
      if(!e.detail?.geometry?.coordinates)return;
      invalidate();route=e.detail;revision=window.KampTrailTrip.getRevision();
      for(const f of [start,end,speed])f.parentNode.hidden=true;
      run.textContent='Check calculated route';open();
    });
    window.addEventListener('kamptrail:routechanged',()=>{if(route){manual();say('Route changed. Reopen Tank stops from Trip.');}});
    function importHours(){
      const values=parse(location.hash);if(!values)return;
      base=Date.now();manual();values.forEach((v,i)=>{tanks[i].value=v;});
      intro.textContent='From Boondock or Bust · '+intro.textContent.replace(/^From Boondock or Bust · /,'');
      history.replaceState(history.state,'',location.pathname+location.search);
      open();run.click();
    }
    window.addEventListener('hashchange',importHours);
    if(parse(window.location?.hash||''))setTimeout(importHours,0);
  }
  return {parse,limits,segment,eligible,directionOK,install};
})();
if(typeof document==='undefined' && typeof module!=='undefined'){module.exports={stations,blocked,nextStop,tankRules};return;}
if(document.getElementById('dump-route-dialog'))return;
const el=(tag,parent,text,css)=>{
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(css)n.style.cssText=css;
  if(parent)parent.append(n);
  return n;
};
function record(action){
  try{
    window.KampTrailBeta?.dumpAction?.(action);
  }catch(_){}
}
const panel=el('dialog',document.body,'','box-sizing:border-box;width:min(650px,94vw);max-height:86vh;overflow:auto;margin:auto;border:1px solid #64796b;border-radius:14px;padding:0;color:#18362e;background:white;font:16px/1.45 system-ui;text-align:left;box-shadow:0 8px 44px #0005');
panel.id='dump-route-dialog';
panel.dataset.version=VERSION;
panel.setAttribute('aria-label','Highway dump stations');
const head=el('div',panel,'','position:sticky;top:0;display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:#164d40;color:white;gap:8px');
el('strong',head,'Highway dump stations','font-size:18px;color:white');
const buttonStyle='cursor:pointer;border:1px solid #b0ccc2;border-radius:8px;font:600 15px/1.3 system-ui;padding:10px 12px;min-height:44px;white-space:normal;max-width:100%;background:#164d40;color:white';
const close=el('button',head,'Close',buttonStyle);close.type='button';close.onclick=()=>panel.close();
const inner=el('div',panel,'','padding:14px 16px;overflow-wrap:anywhere');
el('div',inner,'Selected stops in CT, KS, LA, MT, OH and WA. Agency reports are snapshots. Check the source before you drive.');
const grid=el('div',inner,'','display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:10px;margin:14px 0');
function field(title,items){
  const label=el('label',grid,title,'font:600 14px/1.5 system-ui;color:#18362e;min-width:0');
  const f=el(items?'select':'input',label,'','display:block;width:100%;max-width:100%;min-width:0;box-sizing:border-box;height:44px;background:white;border:1px solid #738b80;border-radius:6px;font:16px system-ui;color:#18362e;padding:5px');
  if(items)for(const [key,value] of Object.entries(items))f.add(new Option(value,key));
  else f.type='date';
  f.onchange=()=>{draw();record('filter');};
  return f;
}
const states={CT:'Connecticut',KS:'Kansas',LA:'Louisiana',MT:'Montana',OH:'Ohio',WA:'Washington'};
const state=field('State',{'':'All six states',...states});
const road=field('Route',{'':'All routes',...Object.fromEntries([...new Set(stations.map(x=>x.route))].sort().map(x=>[x,x]))});
const types={rest:'Rest area',welcome:'Welcome center',plaza:'Service plaza'};
const type=field('Facility type',{'':'All types',...types});
const dirs={EB:'Eastbound',WB:'Westbound',NB:'Northbound',SB:'Southbound',BOTH:'Both directions',unknown:'Direction unverified'};
const dir=field('Travel direction',{'':'All directions',EB:dirs.EB,WB:dirs.WB,NB:dirs.NB,SB:dirs.SB});
const arrival=field('Arrival date');
const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
arrival.value=today();
const reset=el('button',grid,'Reset',buttonStyle+';align-self:end');reset.type='button';
reset.onclick=()=>{for(const f of [state,road,type,dir])f.value='';arrival.value=today();draw();};
const count=el('div',inner,'','font-weight:600;margin-bottom:10px');count.setAttribute('role','status');
const list=el('div',inner);
function link(parent,label,url){
  const a=el('a',parent,label,'color:#075b52;text-decoration:underline;font-weight:600;display:inline-block;padding:7px 14px 7px 0');
  a.href=url;a.target='_blank';a.rel='noopener noreferrer';a.onclick=()=>record('source');
}
function title(x){return x.name+' · '+x.state+' '+x.route+' '+dirs[x.dir]+' · '+(x.mile==null?'Exit '+x.exit:'Mile '+x.mile);}
function draw(){
  list.replaceChildren();
  const date=arrival.value;
  if(!date){count.textContent='Choose your arrival date.';return;}
  const rows=stations.filter(x=>(!state.value||x.state===state.value)&&(!road.value||x.route===road.value)&&(!type.value||x.kind===type.value)&&(!dir.value||x.dir===dir.value||(x.dir==='BOTH'&&(['I-82','SR 24','US 2'].includes(x.route)?['EB','WB']:['NB','SB']).includes(dir.value))))
    .sort((a,b)=>a.state.localeCompare(b.state)||a.route.localeCompare(b.route)||(['WB','SB'].includes(dir.value)?-1:1)*((a.mile??a.exit)-(b.mile??b.exit)));
  count.textContent=rows.length?rows.length+' directional listings · '+date:'No reviewed matches. Try another route or reset filters.';
  for(const x of rows){
    const why=blocked(x,date);
    const card=el('div',list,'','border-top:1px solid #b4cac2;padding:14px 0');
    el('strong',card,title(x),'font:700 17px/1.4 system-ui;color:#14392c');
    el('div',card,types[x.kind]+' · Facility '+x.facility+' · Dump '+(x.dump==='listed'?'listed, status unknown':x.dump),'margin:4px 0');
    if(why)el('div',card,why+' · Plan another stop','color:#8d310f;font-weight:bold');
    if(x.season)el('div',card,x.season);
    const stamp=x.sourceNote||'Official listing';
    el('div',card,stamp+' · Checked '+x.checked+' · '+(date!==x.checked?'Arrival status unconfirmed':x.dump==='listed'?'Availability unverified':'Agency report, not live'),'font-size:14px;color:#476158;margin-top:6px');
    link(card,'Check agency report',x.source);
    if(x.facilitySource)link(card,'Facility details',x.facilitySource);
    if(why){
      const alt=nextStop(x,date,dir.value||x.dir);
      const note=el('div',card,'','background:#e8f4ef;padding:9px;border-radius:7px;color:#123c30');
      if(alt){
        el('div',note,'Next reported open ahead · '+title(alt)+' · Checked '+alt.checked+'. Confirm before travel.');
        link(note,'Verify alternate',alt.source);
      }else el('div',note,'No verified open alternative ahead in this route list. Check nearby options.');
    }
  }
}
tankRules.install({inner,grid,state,road,dir,type,arrival,panel,draw,record,el,buttonStyle,reset});
function launch(parent){
  const btn=el('button',null,'Check highway dumps by date',buttonStyle+';margin:6px 0');
  btn.type='button';btn.setAttribute('aria-haspopup','dialog');
  btn.onclick=()=>{draw();panel.showModal();panel.scrollTop=0;record('open');};
  parent(btn);
}
{
  const results=document.getElementById('result-list');
  if(results&&['dump-stations','free-dump-stations','rest-areas'].includes(new URLSearchParams(location.search).get('mode')))launch(btn=>results.before(btn));
  window.addEventListener('kamptrail:dumpcontrol',e=>{if(e.detail instanceof HTMLElement)launch(btn=>e.detail.append(btn));});
}
})();
