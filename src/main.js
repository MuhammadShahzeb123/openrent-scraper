import { Actor, log } from 'apify';
import axios from 'axios';
import * as cheerio from 'cheerio';

// User agents list (same as Python version)
const userAgentsList = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    "Mozilla/5.0 (Windows NT 6.1; WOW64; rv:2.0b7) Gecko/20100101 Firefox/4.0b7",
    "Mozilla/5.0 (Windows; U; Windows NT 6.1; hu; rv:1.9.2.7) Gecko/20100713 Firefox/3.6.7 GTB7.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_6_2; nb-no) AppleWebKit/533.16 (KHTML, like Gecko) Version/4.1 Safari/533.16",
    "Mozilla/5.0 (Windows NT 6.0) AppleWebKit/536.5 (KHTML, like Gecko) Chrome/19.0.1084.36 Safari/536.5",
    "Mozilla/5.0 (Windows NT 6.1) AppleWebKit/535.1 (KHTML, like Gecko) Chrome/14.0.815.10913 Safari/535.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_7_0) AppleWebKit/535.1 (KHTML, like Gecko) Chrome/14.0.803.0 Safari/535.1"
];

/**
 * Build OpenRent search URL from parameters
 */
function buildSearchUrl(params) {
    const baseUrl = 'https://www.openrent.co.uk/properties-to-rent/';
    const searchParams = new URLSearchParams();
    
    // Add location/term parameter
    if (params.term) {
        searchParams.append('term', params.term);
    }
    
    // Add price range
    if (params.prices_min) {
        searchParams.append('prices_min', params.prices_min.toString());
    }
    if (params.prices_max) {
        searchParams.append('prices_max', params.prices_max.toString());
    }
    
    // Add bedroom range
    if (params.bedrooms_min !== undefined) {
        searchParams.append('bedrooms_min', params.bedrooms_min.toString());
    }
    if (params.bedrooms_max !== undefined) {
        searchParams.append('bedrooms_max', params.bedrooms_max.toString());
    }
    
    // Add search area/radius
    if (params.area) {
        searchParams.append('area', params.area.toString());
    }
    
    // Add availability filter
    if (params.isLive !== undefined) {
        searchParams.append('isLive', params.isLive.toString());
    }
    
    const url = `${baseUrl}?${searchParams.toString()}`;
    log.info(`🔗 Built search URL: ${url}`);
    return url;
}

/**
 * Parse relative time strings like 'around 1 day ago' to actual datetime
 */
function parseRelativeTime(timeStr) {
    if (!timeStr) return new Date();
    
    timeStr = timeStr.toLowerCase().trim();
    const now = new Date();
    
    // Handle special cases
    if (timeStr.includes('just now') || timeStr.includes('today')) {
        return now;
    }
    
    if (timeStr.includes('yesterday')) {
        return new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }
    
    // Extract number and unit using regex
    const pattern = /(?:around\s+)?(\d+)\s+(minute|hour|day|week|month)s?\s+ago/;
    const match = timeStr.match(pattern);
    
    if (match) {
        const number = parseInt(match[1]);
        const unit = match[2];
        
        switch (unit) {
            case 'minute':
                return new Date(now.getTime() - number * 60 * 1000);
            case 'hour':
                return new Date(now.getTime() - number * 60 * 60 * 1000);
            case 'day':
                return new Date(now.getTime() - number * 24 * 60 * 60 * 1000);
            case 'week':
                return new Date(now.getTime() - number * 7 * 24 * 60 * 60 * 1000);
            case 'month':
                return new Date(now.getTime() - number * 30 * 24 * 60 * 60 * 1000);
        }
    }
    
    // Handle "a day ago", "an hour ago" etc.
    if (timeStr.includes('a minute ago') || timeStr.includes('1 minute ago')) {
        return new Date(now.getTime() - 60 * 1000);
    } else if (timeStr.includes('an hour ago') || timeStr.includes('1 hour ago')) {
        return new Date(now.getTime() - 60 * 60 * 1000);
    } else if (timeStr.includes('a day ago') || timeStr.includes('1 day ago')) {
        return new Date(now.getTime() - 24 * 60 * 60 * 1000);
    } else if (timeStr.includes('a week ago') || timeStr.includes('1 week ago')) {
        return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else if (timeStr.includes('a month ago') || timeStr.includes('1 month ago')) {
        return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }
    
    return now;
}

/**
 * Get random user agent
 */
function getRandomUserAgent() {
    return userAgentsList[Math.floor(Math.random() * userAgentsList.length)];
}

/**
 * Parse search URL to extract parameters
 */
function parseSearchUrl(url) {
    try {
        const urlObj = new URL(url);
        const pathParts = urlObj.pathname.split('/');
        const postcode = pathParts[pathParts.length - 1]; // Last part of path
        
        const params = new URLSearchParams(urlObj.search);
        
        return {
            postcode: postcode,
            minPrice: parseInt(params.get('prices_min')) || 0,
            maxPrice: parseInt(params.get('prices_max')) || 999999,
            minBedrooms: parseInt(params.get('bedrooms_min')) || 0,
            maxBedrooms: parseInt(params.get('bedrooms_max')) || 999,
            area: parseInt(params.get('area')) || 1,
            isLive: params.get('isLive') === 'true'
        };
    } catch (error) {
        log.error(`Failed to parse URL: ${error.message}`);
        return null;
    }
}

/**
 * Extract JavaScript arrays from search page script
 */
function extractJavaScriptData(html) {
    const data = {};
    
    // Helper function to clean and parse arrays
    function parseArrayData(rawData) {
        if (!rawData) return [];
        
        try {
            // Method 1: Try direct JSON parse
            return JSON.parse(`[${rawData}]`);
        } catch (e1) {
            try {
                // Method 2: Clean trailing commas and whitespace
                const cleaned = rawData.replace(/,\s*]/g, ']').replace(/,\s*$/g, '').trim();
                return JSON.parse(`[${cleaned}]`);
            } catch (e2) {
                try {
                    // Method 3: Split by comma and parse each item
                    return rawData.split(',')
                        .map(s => s.trim())
                        .filter(s => s && s !== ']')
                        .map(s => {
                            const num = parseInt(s);
                            return isNaN(num) ? s : num;
                        });
                } catch (e3) {
                    log.error(`Failed to parse array data: ${e3.message}`);
                    return [];
                }
            }
        }
    }
    
    // Extract PROPERTYIDS
    const propertyIdsMatch = html.match(/var PROPERTYIDS = \[(.*?)\];/s);
    if (propertyIdsMatch) {
        data.propertyIds = parseArrayData(propertyIdsMatch[1]);
        log.debug(`Parsed ${data.propertyIds.length} property IDs`);
    } else {
        data.propertyIds = [];
    }
    
    // Extract distances
    const distancesMatch = html.match(/var PROPERTYLISTCOMMUTEORDISTANCE = \[(.*?)\];/s);
    if (distancesMatch) {
        data.distances = parseArrayData(distancesMatch[1]);
        log.debug(`Parsed ${data.distances.length} distances`);
    } else {
        data.distances = [];
    }
    
    // Extract prices
    const pricesMatch = html.match(/var prices = \[(.*?)\];/s);
    if (pricesMatch) {
        data.prices = parseArrayData(pricesMatch[1]);
        log.debug(`Parsed ${data.prices.length} prices`);
    } else {
        data.prices = [];
    }
    
    // Extract bedrooms
    const bedroomsMatch = html.match(/var bedrooms = \[(.*?)\];/s);
    if (bedroomsMatch) {
        data.bedrooms = parseArrayData(bedroomsMatch[1]);
        log.debug(`Parsed ${data.bedrooms.length} bedrooms`);
    } else {
        data.bedrooms = [];
    }
    
    // Extract bathrooms
    const bathroomsMatch = html.match(/var bathrooms = \[(.*?)\];/s);
    if (bathroomsMatch) {
        data.bathrooms = parseArrayData(bathroomsMatch[1]);
        log.debug(`Parsed ${data.bathrooms.length} bathrooms`);
    } else {
        data.bathrooms = [];
    }
    
    // Extract islive status
    const isliveMatch = html.match(/var islivelistBool = \[(.*?)\];/s);
    if (isliveMatch) {
        data.islive = parseArrayData(isliveMatch[1]);
        log.debug(`Parsed ${data.islive.length} islive statuses`);
    } else {
        data.islive = [];
    }
      // Extract PROPERTYBYID mapping
    const propertyByIdMatch = html.match(/PROPERTYBYID\s*:\s*\{(.*?)\}/s);
    if (propertyByIdMatch) {
        try {
            const propertyByIdStr = propertyByIdMatch[1].trim().replace(/,$/, '');
            data.propertyToIndex = {};
            
            propertyByIdStr.split(',').forEach(pair => {
                const [propId, index] = pair.split(':').map(s => s.trim());
                if (propId && index !== undefined) {
                    data.propertyToIndex[parseInt(propId)] = parseInt(index);
                }
            });
            log.debug(`Parsed ${Object.keys(data.propertyToIndex).length} property-to-index mappings`);
        } catch (e) {
            log.error(`Failed to parse PROPERTYBYID: ${e.message}`);
            data.propertyToIndex = {};
        }
    } else {
        // Fallback: if arrays are same length, use direct indexing
        if (data.propertyIds.length === data.prices.length && data.prices.length === data.bedrooms.length) {
            log.info('📋 Using direct array indexing (no PROPERTYBYID mapping found)');
            data.propertyToIndex = {};
            data.propertyIds.forEach((id, index) => {
                data.propertyToIndex[id] = index;
            });
            log.debug(`Created ${Object.keys(data.propertyToIndex).length} direct index mappings`);
        } else {
            log.warning('⚠️ No PROPERTYBYID mapping found and arrays have different lengths');
            data.propertyToIndex = {};
        }
    }
    
    return data;
}

/**
 * Filter properties based on search criteria
 */
function filterProperties(data, criteria) {
    const { propertyIds, prices, bedrooms, islive, propertyToIndex } = data;
    const { minPrice, maxPrice, minBedrooms, maxBedrooms } = criteria;
    
    const filtered = [];
    
    propertyIds.forEach(propId => {
        if (!propertyToIndex[propId]) return;
        
        const index = propertyToIndex[propId];
        const price = prices[index] || 0;
        const bedroomCount = bedrooms[index] || 0;
        
        // Apply filters
        if (price < minPrice || price > maxPrice) return;
        if (bedroomCount < minBedrooms || bedroomCount > maxBedrooms) return;
        
        filtered.push({
            id: propId,
            index: index,
            price: price,
            bedrooms: bedroomCount,
            bathrooms: data.bathrooms[index] || 0,
            isLive: islive[index] || 1,
            distance: data.distances[index] || 'N/A'
        });
    });
    
    return filtered;
}

/**
 * Fetch properties data from API in batches
 */
async function fetchPropertiesData(propertyIds, city, headers) {
    const allProperties = [];
    const batchSize = 20;
    
    for (let i = 0; i < propertyIds.length; i += batchSize) {
        const batch = propertyIds.slice(i, i + batchSize);
        const batchNum = Math.floor(i / batchSize) + 1;
        const totalBatches = Math.ceil(propertyIds.length / batchSize);
        
        log.info(`📦 Processing batch ${batchNum}/${totalBatches} (${batch.length} properties)`);
        
        try {
            const params = new URLSearchParams();
            batch.forEach(id => params.append('ids', id.toString()));
            
            const response = await axios.get(
                `https://www.openrent.co.uk/search/propertiesbyid?${params}`,
                { headers }
            );
            
            if (response.data && Array.isArray(response.data)) {
                allProperties.push(...response.data);
            }
            
            // Add delay between batches
            if (i + batchSize < propertyIds.length) {
                await new Promise(resolve => setTimeout(resolve, 1500));
            }
        } catch (error) {
            log.error(`Failed to fetch batch ${batchNum}: ${error.message}`);
        }
    }
    
    return allProperties;
}

/**
 * Scrape individual property details
 */
async function scrapePropertyDetails(property, city, headers, metadata, options = {}) {
    const { propertyDistanceMap, propertyIsLiveMap, propertyIsNewMap, postcode } = metadata;
    const { includeImages = true, includeDescription = true } = options;
    
    try {
        const propertyUrl = `https://www.openrent.co.uk/property-to-rent/${city}/${property.title.replace(/ /g, '-').replace(/,/g, '').toLowerCase()}/${property.id}`;
        
        const response = await axios.get(propertyUrl, { headers });
        const $ = cheerio.load(response.data);
          // Extract property details
        const item = {
            title: property.title || '',
            platform_name: 'OpenRent',
            listing_url: propertyUrl,
            listing_id: property.id.toString(),
            postcode: postcode,
            scrape_timestamp: new Date().toISOString(),
            
            // Apify-specific metadata
            '#debug': {
                propertyId: property.id,
                originalTitle: property.title,
                scrapedAt: new Date().toISOString()
            }
        };
        
        // Price
        item.price_per_month = property.rentPerMonth || 0;
        
        // Last updated
        const relativeTime = property.lastUpdated || '';
        const parsedTime = parseRelativeTime(relativeTime);
        item.last_updated = parsedTime.toISOString();
        
        // Availability and new status
        item.is_available = propertyIsLiveMap[property.id] || 1;
        item.is_new = propertyIsNewMap[property.id] || false;
        
        // Distance
        item.distance = propertyDistanceMap[property.id] || 'N/A';
        
        // Address and property type
        const h1Text = $('h1.mb-0').text() || $('h1.property-title').text() || property.title;
        const addressParts = h1Text.split(',');
        item.property_type = addressParts[0]?.trim() || '';
        item.address = addressParts.slice(1).join(',').trim();
        
        // Bedrooms and bathrooms
        const bedroomText = $('dt:contains("Bedrooms")').next('dd').text().trim() ||
                           $('td span:contains("Bedrooms")').next('strong').text().trim();
        item.bedroom = parseInt(bedroomText) || 0;
        
        const bathroomText = $('dt:contains("Bathrooms")').next('dd').text().trim() ||
                            $('td span:contains("Bathrooms")').next('strong').text().trim();
        item.bathroom = parseInt(bathroomText) || 0;
        
        // Furnished status
        item.furnished_status = $('td:contains("Furnishing")').next('td').text().trim() ||
                               $('td strong:contains("Furnishing")').parent().next('td').text().trim();
        
        // Energy rating
        item.energy_rating = $('td strong:contains("EPC Rating")').parent().next('td').text().trim();
        
        // Available from
        item.available_from = $('td strong:contains("Available From")').parent().next('td').text().trim();
          // Description
        if (includeDescription) {
            const descriptionTexts = $('.or-legacy-description').text() || $('.description').text();
            item.description = descriptionTexts.trim();
        }
        
        // Images
        if (includeImages) {
            const imageUrls = [];
            $('.propertyPic img, img.img-fluid').each((i, el) => {
                const src = $(el).attr('src');
                if (src) {
                    imageUrls.push(src.startsWith('//') ? `https:${src}` : src);
                }
            });
            item.images = imageUrls;
        }
        
        // Deposit
        const depositText = $('td strong:contains("Deposit")').parent().next('td').text().trim();
        if (depositText) {
            item.deposit = parseFloat(depositText.replace(/[£$,]/g, '')) || 0;
        }
        
        // Bills included
        item.bills_included = $('td b:contains("Bills Included")').parent().next('td').find('i.fa-check').length > 0;
        
        return item;
        
    } catch (error) {
        log.error(`Failed to scrape property ${property.id}: ${error.message}`);
        return null;
    }
}

/**
 * Main actor function
 */
Actor.main(async () => {
    try {
        log.info('🚀 Starting OpenRent Property Scraper');
          // Get input from Apify
        const input = await Actor.getInput();
        log.info(`📥 Received input: ${input ? JSON.stringify(input, null, 2) : 'null'}`);
        
        // Validate input - if null, try to read from local INPUT.json for development
        let finalInput = input;
        
        if (!finalInput) {
            log.info('🔧 No input from Apify, trying to read local INPUT.json for development...');
            try {
                // For local development, try to read INPUT.json
                const fs = await import('fs');
                const localInput = JSON.parse(fs.readFileSync('./INPUT.json', 'utf8'));
                finalInput = localInput;
                log.info(`📂 Using local INPUT.json: ${JSON.stringify(finalInput, null, 2)}`);
            } catch (error) {
                throw new Error('No input received! Please provide input through Apify console or ensure INPUT.json exists for local development.');
            }
        }        // Extract and validate required fields
        let { searchMode = 'parameters', startUrls = [], searchParameters, maxItems = 100, maxPages = 5, includeImages = true, includeDescription = true } = finalInput;
        
        // Parse searchParameters if it's a JSON string
        if (typeof searchParameters === 'string') {
            try {
                searchParameters = JSON.parse(searchParameters);
            } catch (error) {
                throw new Error('Invalid JSON format in searchParameters: ' + error.message);
            }
        }
        
        let finalStartUrls = [];
        
        // Handle different input modes
        if (searchMode === 'parameters') {
            // Build URLs from search parameters
            if (!searchParameters) {
                throw new Error('searchParameters is required when searchMode is "parameters"');
            }
            
            // Validate search parameters
            if (!searchParameters.term || searchParameters.term.trim() === '') {
                throw new Error('Location/term is required in search parameters');
            }
            
            // Set defaults for search parameters
            const params = {
                term: searchParameters.term,
                prices_min: searchParameters.prices_min || 1000,
                prices_max: searchParameters.prices_max || 3000,
                bedrooms_min: searchParameters.bedrooms_min !== undefined ? searchParameters.bedrooms_min : 1,
                bedrooms_max: searchParameters.bedrooms_max !== undefined ? searchParameters.bedrooms_max : 3,
                area: searchParameters.area || 3,
                isLive: searchParameters.isLive !== undefined ? searchParameters.isLive : true
            };
            
            // Validate ranges
            if (params.prices_min > params.prices_max) {
                throw new Error('Minimum price cannot be greater than maximum price');
            }
            if (params.bedrooms_min > params.bedrooms_max) {
                throw new Error('Minimum bedrooms cannot be greater than maximum bedrooms');
            }
            
            // Build the search URL
            const searchUrl = buildSearchUrl(params);
            finalStartUrls = [searchUrl];
            
        } else if (searchMode === 'url') {
            // Use direct URLs
            if (!startUrls || !Array.isArray(startUrls) || startUrls.length === 0) {
                throw new Error('startUrls array is required when searchMode is "url"');
            }
            
            // Convert startUrls to array of URLs if needed
            finalStartUrls = startUrls.map(item => {
                if (typeof item === 'string') return item;
                if (typeof item === 'object' && item.url) return item.url;
                throw new Error(`Invalid startUrl format: ${JSON.stringify(item)}`);
            });
            
        } else {
            throw new Error(`Invalid searchMode: ${searchMode}. Must be 'url' or 'parameters'`);
        }        
        log.info(`📋 Configuration:`);
        log.info(`   └─ Search Mode: ${searchMode}`);
        if (searchMode === 'parameters') {
            log.info(`   └─ Location: ${searchParameters.term}`);
            log.info(`   └─ Price Range: £${searchParameters.prices_min || 1000} - £${searchParameters.prices_max || 3000}`);
            log.info(`   └─ Bedrooms: ${searchParameters.bedrooms_min || 1} - ${searchParameters.bedrooms_max || 3}`);
            log.info(`   └─ Search Radius: ${searchParameters.area || 3} miles`);
        }
        log.info(`   └─ URLs to process: ${finalStartUrls.length}`);
        log.info(`   └─ Max items: ${maxItems}`);
        log.info(`   └─ Max pages: ${maxPages}`);
        log.info(`   └─ Include images: ${includeImages}`);
        log.info(`   └─ Include descriptions: ${includeDescription}`);
    
    const dataset = await Actor.openDataset();
    let totalScraped = 0;
      // Process each URL
    for (let urlIndex = 0; urlIndex < finalStartUrls.length; urlIndex++) {
        const startUrl = finalStartUrls[urlIndex];
        
        log.info(`📍 Processing URL ${urlIndex + 1}/${finalStartUrls.length}: ${startUrl}`);
        
        // Parse the search URL
        const searchParams = parseSearchUrl(startUrl);
        if (!searchParams) {
            log.error(`Failed to parse search URL: ${startUrl}`);
            continue;
        }
        
        log.info(`🔍 Search Parameters:`);
        log.info(`   └─ Location: ${searchParams.postcode}`);
        log.info(`   └─ Price Range: £${searchParams.minPrice} - £${searchParams.maxPrice}`);
        log.info(`   └─ Bedrooms: ${searchParams.minBedrooms} - ${searchParams.maxBedrooms}`);
        log.info(`   └─ Search Radius: ${searchParams.area} miles`);
        
        const headers = {
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
            'accept-language': 'en-US,en;q=0.9',
            'cache-control': 'no-cache',
            'pragma': 'no-cache',
            'sec-ch-ua': '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': 'none',
            'sec-fetch-user': '?1',
            'upgrade-insecure-requests': '1',
            'user-agent': getRandomUserAgent()
        };
        
        try {
            // Step 1: Fetch the search page
            log.info('📥 Fetching search page...');
            const searchResponse = await axios.get(startUrl, { headers });
        const $ = cheerio.load(searchResponse.data);
        
        // Step 2: Extract JavaScript data
        log.info('📊 Extracting property data from JavaScript...');
        const jsData = extractJavaScriptData(searchResponse.data);
        
        if (!jsData.propertyIds || jsData.propertyIds.length === 0) {
            log.warning('⚠️ No properties found in search results');
            return;
        }
        
        log.info(`📈 Found ${jsData.propertyIds.length} total properties in area`);
        
        // Step 3: Filter properties
        const filteredProperties = filterProperties(jsData, searchParams);
        
        const availableCount = filteredProperties.filter(p => p.isLive === 1).length;
        const letAgreedCount = filteredProperties.filter(p => p.isLive === 0).length;
        
        log.info(`📊 SEARCH RESULTS SUMMARY:`);
        log.info(`   └─ After applying filters: ${filteredProperties.length}`);
        log.info(`   └─ Status breakdown: ${availableCount} available, ${letAgreedCount} let agreed`);
        
        // Step 4: Extract new listing indicators and city
        const newListingIds = new Set();
        $('.status-box .new').each((i, el) => {
            const listingId = $(el).closest('[data-listing-id]').attr('data-listing-id');
            if (listingId) {
                newListingIds.add(parseInt(listingId));
            }
        });
        
        if (newListingIds.size > 0) {
            log.info(`✅ Found ${newListingIds.size} properties marked as NEW`);
        }
        
        // Extract city from first listing URL
        const firstListingHref = $('a[href*="/property-to-rent/"]').first().attr('href');
        const city = firstListingHref ? firstListingHref.split('/')[3] : '';
        
        // Step 5: Create mapping objects
        const propertyDistanceMap = {};
        const propertyIsLiveMap = {};
        const propertyIsNewMap = {};
        
        filteredProperties.forEach(prop => {
            propertyDistanceMap[prop.id] = prop.distance;
            propertyIsLiveMap[prop.id] = prop.isLive;
            propertyIsNewMap[prop.id] = newListingIds.has(prop.id);
        });
        
        // Step 6: Fetch property data from API
        const propertyIds = filteredProperties.map(p => p.id);
        const limitedPropertyIds = propertyIds.slice(0, maxItems);
        
        log.info(`🔄 Fetching detailed data for ${limitedPropertyIds.length} properties...`);
        
        const apiHeaders = {
            ...headers,
            'accept': '*/*',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'referer': startUrl,
            'user-agent': getRandomUserAgent()
        };
              const propertiesData = await fetchPropertiesData(limitedPropertyIds, city, apiHeaders);
            log.info(`📦 Received data for ${propertiesData.length} properties`);
            
            // Step 7: Scrape individual property details
            let scraped = 0;
            
            for (const property of propertiesData) {
                if (totalScraped >= maxItems) break;
                
                log.info(`🏠 Scraping property ${totalScraped + 1}/${maxItems}: ${property.title}`);
                
                const scrapedHeaders = {
                    ...headers,
                    'user-agent': getRandomUserAgent()
                };
                  const metadata = {
                    propertyDistanceMap,
                    propertyIsLiveMap,
                    propertyIsNewMap,
                    postcode: searchParams.postcode
                };
                
                const options = {
                    includeImages,
                    includeDescription
                };
                
                const item = await scrapePropertyDetails(property, city, scrapedHeaders, metadata, options);
                  if (item) {
                    await dataset.pushData(item);
                    scraped++;
                    totalScraped++;
                    
                    log.info(`✅ Property ${totalScraped} scraped: ${item.title}`);
                    
                    // Add delay between requests
                    await new Promise(resolve => setTimeout(resolve, 1500));
                }
            }
            
            log.info(`✅ Successfully scraped ${scraped} properties from URL ${urlIndex + 1}`);
            
        } catch (error) {
            log.error(`❌ Failed to process URL ${urlIndex + 1}: ${error.message}`);
            // Continue with next URL instead of failing completely
        }
          // Add delay between URLs
        if (urlIndex < finalStartUrls.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 2000));
        }    }log.info(`🎉 Scraping completed! Total properties scraped: ${totalScraped}`);
    
    if (totalScraped === 0) {
        log.warning('⚠️ No properties were scraped. Check your search criteria and try again.');
        log.info('💡 Troubleshooting tips:');
        log.info('   └─ Verify the search URL is valid');
        log.info('   └─ Check if there are properties matching your criteria');
        log.info('   └─ Try expanding your search parameters');
    } else {
        log.info(`📊 Success! Results saved to Apify dataset.`);
        log.info(`🔗 Each property contains: title, price, bedrooms, bathrooms, address, description, images, and more.`);
        
        // Set actor output for Apify console
        await Actor.setValue('OUTPUT', {
            summary: {
                totalScraped,
                timestamp: new Date().toISOString(),
                status: 'completed'
            }
        });
    }
    
    } catch (error) {
        log.error(`💥 Fatal error in main function: ${error.message}`);
        log.error(`Stack trace: ${error.stack}`);
        throw error;
    }
});
