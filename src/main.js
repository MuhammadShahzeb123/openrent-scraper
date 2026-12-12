import { Actor, log } from 'apify';
import axios from 'axios';
import * as cheerio from 'cheerio';

// Modern diverse user agents list for better stealth
const userAgentsList = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/117.0.0.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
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
 * Clean HTML content and decode entities
 */
function cleanHtmlContent(htmlString) {
    if (!htmlString) return '';
    
    // Use cheerio to parse and extract text content
    const $ = cheerio.load(htmlString);
    let textContent = $.text();
    
    // Additional manual cleanup for common HTML entities that might remain
    textContent = textContent
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')  // Replace multiple whitespace with single space
        .trim();
    
    return textContent;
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
 * Extract property details from search page HTML elements
 */
function extractPropertyDetailsFromSearchPage($) {
    const propertyDetails = [];
    
    // Find all property listings on the search page
    $('article, .listing-item, .property-item, [data-listing-id]').each((index, element) => {
        const $element = $(element);
        
        // Try to find the specific UL element with property details
        const $detailsList = $element.find('ul.list-unstyled.d-flex.flex-wrap');
        
        if ($detailsList.length > 0) {
            let bedrooms = 0;
            let bathrooms = 0;
            let location = '';
              // Extract bedroom, bathroom, and location info from the badges
            // Handle both text-body-secondary and text-secondary-emphasis classes
            $detailsList.find('span.text-body-secondary, span.text-secondary-emphasis').each((i, span) => {
                const text = $(span).text().trim();
                
                // Extract bedroom count
                const bedroomMatch = text.match(/(\d+)\s*(?:bedrooms?)?$/i);
                if (bedroomMatch && text.toLowerCase().includes('bedroom')) {
                    bedrooms = parseInt(bedroomMatch[1]) || 0;
                }
                
                // Extract bathroom count
                const bathroomMatch = text.match(/(\d+)\s*(?:bathrooms?)?$/i);
                if (bathroomMatch && text.toLowerCase().includes('bathroom')) {
                    bathrooms = parseInt(bathroomMatch[1]) || 0;
                }
                
                // Extract location (postcode/area) - usually the span without bedroom/bathroom text
                if (!text.toLowerCase().includes('bedroom') && 
                    !text.toLowerCase().includes('bathroom') && 
                    !text.toLowerCase().includes('tenant') &&
                    !text.toLowerCase().includes('max') &&
                    text.length > 0 && 
                    !text.match(/^\d+$/)) {
                    location = text;
                }
            });
            
            // Try to get property ID from data attribute or URL
            let propertyId = null;
            const dataId = $element.attr('data-listing-id') || $element.find('[data-listing-id]').attr('data-listing-id');
            if (dataId) {
                propertyId = parseInt(dataId);
            } else {
                // Try to extract from property URL
                const propertyLink = $element.find('a[href*="/property-to-rent/"]').attr('href');
                if (propertyLink) {
                    const idMatch = propertyLink.match(/\/(\d+)$/);
                    if (idMatch) {
                        propertyId = parseInt(idMatch[1]);
                    }
                }
            }
            
            if (propertyId && (bedrooms > 0 || bathrooms > 0 || location)) {
                propertyDetails.push({
                    propertyId,
                    bedrooms,
                    bathrooms,
                    location: location || ''
                });
                
                log.debug(`🏠 Property ${propertyId}: ${bedrooms} bed, ${bathrooms} bath, location: ${location}`);
            }
        }
    });
    
    log.info(`📋 Extracted property details from search page for ${propertyDetails.length} properties`);
    return propertyDetails;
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
                await new Promise(resolve => setTimeout(resolve, 500));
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
    const { propertyDistanceMap, propertyIsLiveMap, propertyIsNewMap, propertyDetailMap, postcode } = metadata;
    const { includeImages = true, includeDescription = true } = options;
    
    try {
        const propertyUrl = `https://www.openrent.co.uk/property-to-rent/${city}/${property.title.replace(/ /g, '-').replace(/,/g, '').toLowerCase()}/${property.id}`;
        
        const response = await axios.get(propertyUrl, { headers });

        // The detail page can be blocked by OpenRent's WAF challenge. The JSON
        // API already has enough data to emit a useful item, so don't fail.
        if (response.status === 202 || !response.data || String(response.data).length < 5000) {
            log.warning(`⚠️ Detail page blocked for property ${property.id}; using JSON API data`);
            return buildItemFromApi(property, propertyUrl, options);
        }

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
        item.property_type = addressParts[0]?.trim() || '';        item.address = addressParts.slice(1).join(',').trim();
          // Bedrooms and bathrooms - prefer values from propertyDetailMap if available
        let bedroomValue = 0;
        let bathroomValue = 0;
        let locationValue = '';
        
        // First, try to get values from search page data
        if (propertyDetailMap && propertyDetailMap[property.id]) {
            const detail = propertyDetailMap[property.id];
            bedroomValue = detail.bedrooms || 0;
            bathroomValue = detail.bathrooms || 0;
            locationValue = detail.location || '';
            log.debug(`🏠 Using search page data for property ${property.id}: ${bedroomValue} bed, ${bathroomValue} bath, location: ${locationValue}`);
        }
        
        // If not found in search page data, fallback to scraping the detail page
        if (bedroomValue === 0 || bathroomValue === 0) {
            // Try the new badge-based layout first (for non-logged-in users)
            const badgeContainer = $('ul.list-unstyled');
            if (badgeContainer.length) {
                // Look for bedroom info in badge spans - handle both class names
                badgeContainer.find('span.text-body-secondary, span.text-secondary-emphasis').each((i, el) => {
                    const text = $(el).text().trim();
                    
                    // Match patterns like "3 bedrooms" or "3"
                    if (text.match(/\d+.*bedroom/i)) {
                        const match = text.match(/(\d+)/);
                        if (match && bedroomValue === 0) {
                            bedroomValue = parseInt(match[1]) || 0;
                        }
                    }
                    
                    // Match patterns like "3 bathrooms" or "3"
                    if (text.match(/\d+.*bathroom/i)) {
                        const match = text.match(/(\d+)/);
                        if (match && bathroomValue === 0) {
                            bathroomValue = parseInt(match[1]) || 0;
                        }
                    }
                });
            }
        }
        
        // If still 0, try the legacy feature table layout (for logged-in users)
        if (bedroomValue === 0 || bathroomValue === 0) {
            const bedroomElement = $('.or-legacy-feature-table dt:contains("Bedrooms")').next('dd');
            const bathroomElement = $('.or-legacy-feature-table dt:contains("Bathrooms")').next('dd');
            
            if (bedroomValue === 0 && bedroomElement.length && bedroomElement.text().trim()) {
                bedroomValue = parseInt(bedroomElement.text().trim()) || 0;
            }
            if (bathroomValue === 0 && bathroomElement.length && bathroomElement.text().trim()) {
                bathroomValue = parseInt(bathroomElement.text().trim()) || 0;
            }
        }
        
        // If still 0, try alternative selectors for older layouts
        if (bedroomValue === 0 || bathroomValue === 0) {
            // Try table-based layout
            const bedroomTd = $('td:contains("Bedrooms")').next('td');
            const bathroomTd = $('td:contains("Bathrooms")').next('td');
            
            if (bedroomValue === 0 && bedroomTd.length) {
                bedroomValue = parseInt(bedroomTd.text().trim()) || 0;
            }
            if (bathroomValue === 0 && bathroomTd.length) {
                bathroomValue = parseInt(bathroomTd.text().trim()) || 0;
            }
            
            // Try simple dt/dd layout without specific parent class
            if (bedroomValue === 0) {
                const simpleBedroom = $('dt:contains("Bedrooms")').next('dd');
                if (simpleBedroom.length) {
                    bedroomValue = parseInt(simpleBedroom.text().trim()) || 0;
                }
            }
            if (bathroomValue === 0) {
                const simpleBathroom = $('dt:contains("Bathrooms")').next('dd');
                if (simpleBathroom.length) {
                    bathroomValue = parseInt(simpleBathroom.text().trim()) || 0;
                }
            }
        }          item.bedroom = bedroomValue;
        item.bathroom = bathroomValue;
        
        // Add location if we got it from search page
        if (locationValue) {
            item.location = locationValue;
        }
        
        // Log the extracted values
        log.info(`🛏️ Property ${property.id}: ${item.bedroom} bedrooms, ${item.bathroom} bathrooms, location: ${locationValue || 'N/A'}`);
        
        // Furnished status
        item.furnished_status = $('td:contains("Furnishing")').next('td').text().trim() ||
                               $('td strong:contains("Furnishing")').parent().next('td').text().trim();
        
        // Energy rating
        item.energy_rating = $('td strong:contains("EPC Rating")').parent().next('td').text().trim();
        
        // Available from
        item.available_from = $('td strong:contains("Available From")').parent().next('td').text().trim();          // Description - try multiple selectors
        if (includeDescription) {
            let descriptionText = $('.or-legacy-description').text() || $('.description').text();
            
            // Fallback: try the XPATH equivalent selector for #descriptionText/div
            if (!descriptionText || descriptionText.trim() === '') {
                descriptionText = $('#descriptionText div').html() || $('#descriptionText div').text();
            }
            
            // Additional fallback selectors
            if (!descriptionText || descriptionText.trim() === '') {
                descriptionText = $('.property-description').text() || 
                                 $('[data-testid="description"]').text() ||
                                 $('.listing-description').text();
            }
            
            // Clean HTML content and decode entities
            item.description = cleanHtmlContent(descriptionText);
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
 * Normalize a location name into an OpenRent URL slug.
 */
function locationToSlug(location) {
    return String(location || '')
        .toLowerCase()
        .trim()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

function parseBedroomsFromProperty(property) {
    for (const detail of property.details || []) {
        const match = String(detail).match(/(\d+)\s*bed/i);
        if (match) return parseInt(match[1], 10);
    }
    const match = String(property.title || '').match(/(\d+)\s*bed/i);
    return match ? parseInt(match[1], 10) : 0;
}

function parseBathroomsFromProperty(property) {
    for (const detail of property.details || []) {
        const match = String(detail).match(/(\d+)\s*bath/i);
        if (match) return parseInt(match[1], 10);
    }
    return 1;
}

function propertyTypeFromTitle(title) {
    const text = String(title || '').toLowerCase();
    if (text.includes('studio')) return 'Studio';
    if (text.includes('room')) return 'Room';
    if (text.includes('flat') || text.includes('apartment')) return 'Flat';
    if (text.includes('house') || text.includes('maisonette') || text.includes('bungalow')) return 'House';
    return '';
}

function postcodeFromListingUrl(url) {
    const slug = String(url || '').replace(/\/$/, '').split('/').slice(-2, -1)[0] || '';
    const match = slug.match(/-([a-z]{1,2}\d{1,2}[a-z]?)$/i);
    return match ? match[1].toUpperCase() : '';
}

function propertyMatchesFilters(property, filters) {
    const price = Number(property.rentPerMonth) || 0;
    if (price < filters.minPrice || price > filters.maxPrice) return false;
    const bedrooms = parseBedroomsFromProperty(property);
    if (bedrooms < filters.minBedrooms || bedrooms > filters.maxBedrooms) return false;
    if (filters.isLive && property.letAgreed) return false;
    return true;
}

/**
 * Build a dataset item from the public propertiesbyid JSON API. Used when the
 * HTML search/detail pages are blocked by OpenRent's AWS WAF challenge.
 */
function buildItemFromApi(property, listingUrl, options = {}) {
    const { includeImages = true, includeDescription = true } = options;
    const title = property.title || '';
    const description = String(property.description || '').trim();
    const parts = title.split(',');
    const furnishing = (property.details || []).find(detail => /furnish/i.test(String(detail))) || '';

    const item = {
        title,
        platform_name: 'OpenRent',
        listing_url: listingUrl,
        listing_id: String(property.id),
        postcode: postcodeFromListingUrl(listingUrl),
        price_per_month: Number(property.rentPerMonth) || 0,
        bedroom: parseBedroomsFromProperty(property),
        bathroom: parseBathroomsFromProperty(property),
        property_type: propertyTypeFromTitle(title),
        address: parts.slice(1).join(',').trim(),
        distance: property.distance ? `${property.distance} miles` : 'N/A',
        furnished_status: furnishing,
        bills_included: /bills?\s+included/i.test(description),
        is_available: property.letAgreed ? 0 : 1,
        is_new: Boolean(property.isNew),
        last_updated: parseRelativeTime(property.lastUpdated).toISOString(),
        scrape_timestamp: new Date().toISOString(),
        '#debug': {
            propertyId: property.id,
            source: 'sitemap-api-fallback',
            scrapedAt: new Date().toISOString()
        }
    };

    if (includeDescription) item.description = description;
    if (includeImages) {
        item.images = property.imageUrl
            ? [property.imageUrl.startsWith('//') ? `https:${property.imageUrl}` : property.imageUrl]
            : [];
    }

    return item;
}

/**
 * WAF fallback: discover listing IDs from OpenRent's public sitemaps and fetch
 * their data from the public propertiesbyid JSON endpoint (batches of 20).
 */
async function scrapeViaSitemap(location, filters, limit, options, dataset, maxPages, headers) {
    const slug = locationToSlug(location);
    if (!slug) {
        log.warning('⚠️ Could not derive a sitemap slug from the location');
        return 0;
    }

    log.info(`🗺️ Falling back to the public sitemap for "${location}" (slug: "${slug}")`);
    const sitemapHeaders = { ...headers, accept: 'application/xml,text/xml,*/*' };
    const urlById = new Map();

    for (const file of ['sitemap-listings-1.xml', 'sitemap-listings-2.xml']) {
        try {
            const response = await axios.get(`https://www.openrent.co.uk/${file}`, {
                headers: sitemapHeaders,
                timeout: 60000
            });
            const xml = String(response.data || '');
            let added = 0;
            for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
                const url = match[1];
                if (!url.includes(`/property-to-rent/${slug}/`)) continue;
                const id = url.replace(/\/$/, '').split('/').pop();
                if (/^\d+$/.test(id) && !urlById.has(id)) {
                    urlById.set(id, url);
                    added++;
                }
            }
            log.info(`   └─ ${file}: ${added} listings for "${slug}"`);
        } catch (error) {
            log.warning(`⚠️ Failed to load ${file}: ${error.message}`);
        }
    }

    const ids = [...urlById.keys()];
    if (ids.length === 0) {
        log.warning(`⚠️ No sitemap listings found for "${location}"`);
        return 0;
    }

    log.info(`🗂️ Found ${ids.length} sitemap listings; querying the JSON API in batches of 20...`);
    const batchSize = 20;
    const maxBatches = Math.min(Math.ceil(ids.length / batchSize), Math.max(5, (Number(maxPages) || 2) * 10));
    const apiHeaders = {
        ...headers,
        accept: 'application/json, text/plain, */*',
        referer: 'https://www.openrent.co.uk/'
    };

    let scraped = 0;
    let scanned = 0;

    for (let i = 0; i < ids.length && scraped < limit && i / batchSize < maxBatches; i += batchSize) {
        const batch = ids.slice(i, i + batchSize);
        const params = new URLSearchParams();
        batch.forEach(id => params.append('ids', id));

        try {
            const response = await axios.get(`https://www.openrent.co.uk/search/propertiesbyid?${params}`, {
                headers: apiHeaders,
                timeout: 30000
            });
            const properties = Array.isArray(response.data) ? response.data : [];
            scanned += batch.length;

            for (const property of properties) {
                if (scraped >= limit) break;
                if (!propertyMatchesFilters(property, filters)) continue;
                const listingUrl = urlById.get(String(property.id)) || `https://www.openrent.co.uk/property-to-rent/${slug}/${property.id}`;
                const item = buildItemFromApi(property, listingUrl, options);
                await dataset.pushData(item);
                scraped++;
                log.info(`✅ Property ${scraped} scraped (sitemap): ${item.title}`);
            }
        } catch (error) {
            log.warning(`⚠️ Sitemap detail batch failed: ${error.message}`);
        }

        await new Promise(resolve => setTimeout(resolve, 250));
    }

    log.info(`🗺️ Sitemap fallback finished: ${scraped} matching properties from ${scanned} scanned listings`);
    return scraped;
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
            }        }        // Extract and validate required fields
        let { 
            location,
            minPrice,
            maxPrice,
            minBedrooms,
            maxBedrooms,
            radius,
            includeLiveOnly,
            maxItems = 100, 
            maxPages = 10, 
            includeImages = true, 
            includeDescription = true 
        } = finalInput;
        
        // Build searchParameters from the input schema fields
        const searchParameters = {
            term: location,
            prices_min: minPrice || 500,
            prices_max: maxPrice || 2000,
            bedrooms_min: minBedrooms !== undefined ? minBedrooms : 1,
            bedrooms_max: maxBedrooms !== undefined ? maxBedrooms : 3,
            area: radius !== undefined ? radius : 5,
            isLive: includeLiveOnly !== undefined ? includeLiveOnly : true
        };        
        let finalStartUrls = [];
        
        // Validate that location is provided
        if (!location || location.trim() === '') {
            throw new Error('Location is required');
        }
        
        // Set defaults for search parameters
        const params = {
            term: searchParameters.term,
            prices_min: searchParameters.prices_min,
            prices_max: searchParameters.prices_max,
            bedrooms_min: searchParameters.bedrooms_min,
            bedrooms_max: searchParameters.bedrooms_max,
            area: searchParameters.area,
            isLive: searchParameters.isLive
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
        log.info(`📋 Configuration:`);
        log.info(`   └─ Location: ${searchParameters.term}`);
        log.info(`   └─ Price Range: £${searchParameters.prices_min} - £${searchParameters.prices_max}`);
        log.info(`   └─ Bedrooms: ${searchParameters.bedrooms_min} - ${searchParameters.bedrooms_max}`);
        log.info(`   └─ Search Radius: ${searchParameters.area} miles`);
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

        // OpenRent protects its HTML pages with an AWS WAF challenge (HTTP 202,
        // empty body). Fall back to the public sitemap + JSON API instead.
        if (searchResponse.status === 202 || !searchResponse.data || String(searchResponse.data).length < 5000) {
            log.warning('⚠️ Search page is blocked by an AWS WAF challenge. Using the sitemap + JSON API fallback...');
            const fallbackCount = await scrapeViaSitemap(
                location,
                searchParams,
                maxItems - totalScraped,
                { includeImages, includeDescription },
                dataset,
                maxPages,
                headers
            );
            totalScraped += fallbackCount;
            continue;
        }

        const $ = cheerio.load(searchResponse.data);
        
        // Step 2: Extract property details from search page HTML
        log.info('🏠 Extracting property details from search page...');
        const searchPageDetails = extractPropertyDetailsFromSearchPage($);
        
        // Step 3: Extract JavaScript data
        log.info('📊 Extracting property data from JavaScript...');
        const jsData = extractJavaScriptData(searchResponse.data);
          if (!jsData.propertyIds || jsData.propertyIds.length === 0) {
            log.warning('⚠️ No properties found in search results; trying the sitemap + JSON API fallback...');
            const fallbackCount = await scrapeViaSitemap(
                location,
                searchParams,
                maxItems - totalScraped,
                { includeImages, includeDescription },
                dataset,
                maxPages,
                headers
            );
            totalScraped += fallbackCount;
            continue;
        }
        
        log.info(`📈 Found ${jsData.propertyIds.length} total properties in area`);
        
        // Step 4: Filter properties
        const filteredProperties = filterProperties(jsData, searchParams);
        
        const availableCount = filteredProperties.filter(p => p.isLive === 1).length;
        const letAgreedCount = filteredProperties.filter(p => p.isLive === 0).length;
        
        log.info(`📊 SEARCH RESULTS SUMMARY:`);
        log.info(`   └─ After applying filters: ${filteredProperties.length}`);
        log.info(`   └─ Status breakdown: ${availableCount} available, ${letAgreedCount} let agreed`);
        
        // Step 5: Extract new listing indicators and city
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
        
        // Create property detail lookup map from search page
        const propertyDetailMap = {};
        searchPageDetails.forEach(detail => {
            propertyDetailMap[detail.propertyId] = detail;
        });
        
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
                  // Create fresh headers for each property request to avoid detection
                const scrapedHeaders = {
                    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
                    'accept-language': 'en-US,en;q=0.9',
                    'cache-control': 'no-cache',
                    'pragma': 'no-cache',
                    'sec-ch-ua': '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
                    'sec-ch-ua-mobile': '?0',
                    'sec-ch-ua-platform': '"Windows"',
                    'sec-fetch-dest': 'document',
                    'sec-fetch-mode': 'navigate',
                    'sec-fetch-site': 'cross-site',
                    'sec-fetch-user': '?1',
                    'upgrade-insecure-requests': '1',
                    'user-agent': getRandomUserAgent(),
                    'referer': 'https://www.openrent.co.uk/',
                    'dnt': '1',
                    'connection': 'keep-alive'
                };                const metadata = {
                    propertyDistanceMap,
                    propertyIsLiveMap,
                    propertyIsNewMap,
                    propertyDetailMap,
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
                    totalScraped++;                    log.info(`✅ Property ${totalScraped} scraped: ${item.title}`);
                    
                    // Minimal delay to avoid overwhelming the server
                    await new Promise(resolve => setTimeout(resolve, 200));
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
