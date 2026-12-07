<?php
/**
 * Plugin Name: Migration Master Connector
 * Description: Connects a WordPress source site to Migration Master and exposes authenticated export endpoints.
 * Version: 0.1.0
 * Author: Migration Master
 * Text Domain: migration-master-connector
 */

if (!defined('ABSPATH')) {
    exit;
}

define('MMC_VERSION', '0.1.0');
define('MMC_OPTION_KEY', 'mmc_connector_settings');
define('MMC_WOO_KEYS_OPTION', 'mmc_woo_api_keys');
define('MMC_REST_NAMESPACE', 'migration-master/v1');

function mmc_default_settings() {
    $install_config = mmc_read_install_config();

    return array(
        'app_url' => !empty($install_config['app_url']) ? mmc_normalize_url($install_config['app_url']) : 'https://migrationmaster.online',
        'connection_token' => !empty($install_config['connection_token']) ? sanitize_text_field($install_config['connection_token']) : '',
        'connection_state' => 'DISCONNECTED',
        'project_name' => !empty($install_config['project_name']) ? sanitize_text_field($install_config['project_name']) : '',
        'site_name' => get_bloginfo('name'),
        'site_url' => home_url('/'),
        'rest_url' => rest_url(),
        'admin_url' => admin_url(),
        'wp_version' => get_bloginfo('version'),
        'plugin_version' => MMC_VERSION,
        'last_error' => '',
        'connected_at' => '',
    );
}

function mmc_get_settings() {
    return wp_parse_args(get_option(MMC_OPTION_KEY, array()), mmc_default_settings());
}

function mmc_update_settings(array $updates) {
    update_option(MMC_OPTION_KEY, array_merge(mmc_get_settings(), $updates));
}

function mmc_install_config_path() {
    return trailingslashit(plugin_dir_path(__FILE__)) . 'mmc-config.json';
}

function mmc_read_install_config() {
    $path = mmc_install_config_path();

    if (!file_exists($path)) {
        return array();
    }

    $raw = file_get_contents($path);
    $decoded = json_decode($raw, true);

    return is_array($decoded) ? $decoded : array();
}

/**
 * Returns a valid WooCommerce API key pair, reusing a cached pair only if it
 * still exists (i.e. hasn't been manually revoked) in WooCommerce's own
 * key table. If the cached pair is missing/stale, it is discarded and a
 * fresh pair is generated.
 *
 * @return array|null ['consumer_key' => ..., 'consumer_secret' => ...] or null if WooCommerce isn't active / generation failed.
 */
function mmc_get_or_create_woocommerce_keys() {
    if (!class_exists('WooCommerce')) {
        return null;
    }

    $existing = get_option(MMC_WOO_KEYS_OPTION);

    if (
        !empty($existing['consumer_key']) &&
        !empty($existing['consumer_secret']) &&
        mmc_woo_key_still_valid($existing['consumer_key'])
    ) {
        return $existing;
    }

    // Cached pair is missing, incomplete, or was revoked on the WooCommerce side.
    // Clear it out so we don't keep re-checking a dead value, then regenerate.
    delete_option(MMC_WOO_KEYS_OPTION);

    $admin_id = mmc_get_admin_user_id();
    $generated = mmc_generate_woocommerce_keys($admin_id);

    if (is_wp_error($generated)) {
        return null;
    }

    update_option(MMC_WOO_KEYS_OPTION, $generated);

    return $generated;
}

/**
 * Checks whether a given (plaintext) consumer key still has a matching row
 * in WooCommerce's own API keys table — i.e. hasn't been manually revoked
 * via WooCommerce -> Settings -> Advanced -> REST API.
 *
 * @param string $consumer_key Plaintext consumer key (e.g. 'ck_...').
 * @return bool
 */
function mmc_woo_key_still_valid($consumer_key) {
    global $wpdb;

    if (empty($consumer_key) || !function_exists('wc_api_hash')) {
        return false;
    }

    $hashed = wc_api_hash($consumer_key);

    $exists = $wpdb->get_var($wpdb->prepare(
        "SELECT key_id FROM {$wpdb->prefix}woocommerce_api_keys WHERE consumer_key = %s",
        $hashed
    ));

    return !empty($exists);
}

function mmc_attempt_connect(array $settings) {
    $app_url = mmc_normalize_url($settings['app_url'] ?? '');
    $token = trim((string) ($settings['connection_token'] ?? ''));

    if (empty($app_url) || empty($token)) {
        return new WP_Error('mmc_missing_fields', 'App URL and connection token are required.');
    }

    $woo_keys = mmc_get_or_create_woocommerce_keys();

    $payload = array(
        'token' => $token,
        'site_url' => home_url('/'),
        'site_name' => get_bloginfo('name'),
        'rest_url' => rest_url(),
        'admin_url' => admin_url(),
        'wp_version' => get_bloginfo('version'),
        'plugin_version' => MMC_VERSION,
        'woocommerce_active' => class_exists('WooCommerce'),
        'woo_consumer_key' => $woo_keys['consumer_key'] ?? null,
        'woo_consumer_secret' => $woo_keys['consumer_secret'] ?? null,
    );

    $response = wp_remote_post(
        trailingslashit($app_url) . 'api/wordpress/wordpress-connector/connect',
        array(
            'timeout' => 20,
            'headers' => array(
                'Content-Type' => 'application/json',
                'Accept' => 'application/json',
            ),
            'body' => wp_json_encode($payload),
        )
    );

    if (is_wp_error($response)) {
        return $response;
    }

    $status_code = wp_remote_retrieve_response_code($response);
    $body = json_decode(wp_remote_retrieve_body($response), true);

    if ($status_code < 200 || $status_code >= 300 || empty($body['project'])) {
        return new WP_Error(
            'mmc_connect_failed',
            $body['message'] ?? 'Unable to connect to Migration Master.'
        );
    }

    mmc_update_settings(array(
        'connection_state' => 'CONNECTED',
        'project_name' => $body['project']['project_name'] ?? '',
        'site_name' => get_bloginfo('name'),
        'site_url' => home_url('/'),
        'connected_at' => current_time('mysql'),
        'last_error' => '',
    ));

    return $body;
}

function mmc_admin_menu() {
    add_options_page(
        'Migration Master Connector',
        'Migration Master Connector',
        'manage_options',
        'migration-master-connector',
        'mmc_render_settings_page'
    );
}
add_action('admin_menu', 'mmc_admin_menu');

function mmc_admin_init() {
    add_action('admin_post_mmc_save_settings', 'mmc_handle_save_settings');
    add_action('admin_post_mmc_connect', 'mmc_handle_connect');
    add_action('admin_post_mmc_disconnect', 'mmc_handle_disconnect');
}
add_action('admin_init', 'mmc_admin_init');
add_action('admin_init', 'mmc_maybe_bootstrap_connection');
add_action('rest_api_init', 'mmc_register_routes');

/**
 * Registers the plugin and, when it ships pre-configured, connects immediately.
 *
 * Activation is the moment the merchant has already installed and enabled the
 * plugin, so it is the only point where connecting needs no further action from
 * them. Previously the bootstrap only ran when the settings page happened to be
 * visited, so a merchant who installed the zip and left still showed as
 * disconnected — which read as the plugin not having worked.
 */
function mmc_on_activation() {
    mmc_bootstrap_from_install_config();

    // Creates the WooCommerce REST keys the export endpoints authenticate with.
    // Generated here as well as during connect so a site without WooCommerce
    // simply produces nothing rather than failing activation.
    mmc_get_or_create_woocommerce_keys();
}
register_activation_hook(__FILE__, 'mmc_on_activation');

/**
 * Connects using the app URL and token baked into mmc-config.json, if present.
 *
 * Idempotent: a site already connected is left alone, so it is safe to call from
 * both activation and an admin page view.
 */
function mmc_bootstrap_from_install_config() {
    $install_config = mmc_read_install_config();

    if (empty($install_config['auto_connect']) || empty($install_config['connection_token']) || empty($install_config['app_url'])) {
        return;
    }

    $settings = mmc_get_settings();

    if (!empty($settings['connection_state']) && $settings['connection_state'] === 'CONNECTED') {
        return;
    }

    $merged_settings = array_merge(
        $settings,
        array(
            'app_url' => mmc_normalize_url($install_config['app_url']),
            'connection_token' => sanitize_text_field($install_config['connection_token']),
            'project_name' => sanitize_text_field($install_config['project_name'] ?? ''),
        )
    );

    mmc_update_settings($merged_settings);
    $result = mmc_attempt_connect(mmc_get_settings());

    if (is_wp_error($result)) {
        // Not fatal: the settings are saved, so the merchant can retry from the
        // settings page or the next admin page view. The error is surfaced there
        // rather than shown here, where there is no UI.
        mmc_update_settings(array(
            'connection_state' => 'DISCONNECTED',
            'last_error' => $result->get_error_message(),
        ));
    }
}

/**
 * Fallback for sites that installed the plugin before it shipped pre-configured,
 * or whose activation hook could not reach the app (a firewall blocking outbound
 * requests, for example). Retries quietly whenever the settings page is opened.
 */
function mmc_maybe_bootstrap_connection() {
    if (!is_admin()) {
        return;
    }

    global $pagenow;
    $page = $_GET['page'] ?? '';

    if ($pagenow !== 'options-general.php' || $page !== 'migration-master-connector') {
        return;
    }

    mmc_bootstrap_from_install_config();
}

function mmc_render_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }

    $settings = mmc_get_settings();
    $connected = $settings['connection_state'] === 'CONNECTED';
    ?>
    <div class="wrap">
        <h1>Migration Master Connector</h1>
        <p>Connect this WordPress source site to Migration Master and expose authenticated export endpoints.</p>

        <div style="margin: 16px 0; padding: 12px 16px; background: #fff; border: 1px solid #dcdcde; border-radius: 6px;">
            <strong>Status:</strong>
            <?php if ($connected) : ?>
                <span style="color: #0a7a2f;">Connected</span>
            <?php elseif ($settings['connection_state'] === 'PENDING_CONNECTOR') : ?>
                <span style="color: #b45309;">Waiting for app connection</span>
            <?php else : ?>
                <span style="color: #666;">Not connected</span>
            <?php endif; ?>
            <div style="margin-top: 6px; color: #555;">
                Site: <code><?php echo esc_html($settings['site_url']); ?></code>
            </div>
        </div>

        <?php if (!empty($settings['last_error'])) : ?>
            <div style="margin: 16px 0; padding: 12px 16px; background: #fff0f0; border: 1px solid #f1b4b4; border-radius: 6px; color: #9b1c1c;">
                <?php echo esc_html($settings['last_error']); ?>
            </div>
        <?php endif; ?>

        <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="max-width: 760px;">
            <?php wp_nonce_field('mmc_save_settings'); ?>
            <input type="hidden" name="action" value="mmc_save_settings" />

            <table class="form-table" role="presentation">
                <tr>
                    <th scope="row"><label for="app_url">Migration Master App URL</label></th>
                    <td>
                        <input name="app_url" id="app_url" type="url" class="regular-text" value="<?php echo esc_attr($settings['app_url']); ?>" />
                        <p class="description">The URL of your Migration Master app, for example <code>https://migrationmaster.online</code>.</p>
                    </td>
                </tr>
                <tr>
                    <th scope="row"><label for="connection_token">Connection Token</label></th>
                    <td>
                        <input name="connection_token" id="connection_token" type="text" class="regular-text" value="<?php echo esc_attr($settings['connection_token']); ?>" />
                        <p class="description">Paste the connector token generated from the app dashboard.</p>
                    </td>
                </tr>
            </table>

            <p class="submit">
                <button type="submit" class="button button-secondary">Save Settings</button>
                <button type="submit" class="button button-primary" name="mmc_action" value="connect">Connect to App</button>
            </p>
        </form>

        <?php if ($connected) : ?>
            <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                <?php wp_nonce_field('mmc_disconnect'); ?>
                <input type="hidden" name="action" value="mmc_disconnect" />
                <p class="submit">
                    <button type="submit" class="button">Disconnect</button>
                </p>
            </form>
        <?php endif; ?>

        <hr />

        <h2>Authenticated endpoints</h2>
        <ul>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/ping</code></li>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/site-info</code></li>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/posts</code></li>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/pages</code></li>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/media</code></li>
            <li><code>/wp-json/<?php echo esc_html(MMC_REST_NAMESPACE); ?>/terms</code></li>
        </ul>
    </div>
    <?php
}

function mmc_handle_save_settings() {
    if (!current_user_can('manage_options')) {
        wp_die('Unauthorized', 403);
    }

    check_admin_referer('mmc_save_settings');

    $settings = mmc_get_settings();
    $settings['app_url'] = mmc_normalize_url(wp_unslash($_POST['app_url'] ?? $settings['app_url']));
    $settings['connection_token'] = sanitize_text_field(wp_unslash($_POST['connection_token'] ?? $settings['connection_token']));
    $settings['site_name'] = get_bloginfo('name');
    $settings['site_url'] = home_url('/');
    $settings['rest_url'] = rest_url();
    $settings['admin_url'] = admin_url();
    $settings['wp_version'] = get_bloginfo('version');
    $settings['plugin_version'] = MMC_VERSION;
    $settings['last_error'] = '';

    update_option(MMC_OPTION_KEY, $settings);

    if (isset($_POST['mmc_action']) && $_POST['mmc_action'] === 'connect') {
        mmc_handle_connect();
        return;
    }

    wp_safe_redirect(admin_url('options-general.php?page=migration-master-connector&updated=1'));
    exit;
}

function mmc_handle_connect() {
    if (!current_user_can('manage_options')) {
        wp_die('Unauthorized', 403);
    }

    check_admin_referer('mmc_save_settings');

    $result = mmc_attempt_connect(mmc_get_settings());

    if (is_wp_error($result)) {
        mmc_update_settings(array(
            'connection_state' => 'DISCONNECTED',
            'last_error' => $result->get_error_message(),
        ));
        wp_safe_redirect(admin_url('options-general.php?page=migration-master-connector&error=request_failed'));
        exit;
    }

    wp_safe_redirect(admin_url('options-general.php?page=migration-master-connector&connected=1'));
    exit;
}

function mmc_handle_disconnect() {
    if (!current_user_can('manage_options')) {
        wp_die('Unauthorized', 403);
    }

    check_admin_referer('mmc_disconnect');

    mmc_update_settings(array(
        'connection_state' => 'DISCONNECTED',
        'project_name' => '',
        'connected_at' => '',
        'last_error' => '',
    ));

    wp_safe_redirect(admin_url('options-general.php?page=migration-master-connector&disconnected=1'));
    exit;
}

function mmc_register_routes() {
    register_rest_route(
        MMC_REST_NAMESPACE,
        '/capabilities',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_capabilities',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/url-inventory',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_url_inventory',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );


    register_rest_route(
        MMC_REST_NAMESPACE,
        '/ping',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_ping',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/site-info',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_site_info',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/posts',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_posts',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/pages',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_pages',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/media',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_media',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );

    register_rest_route(
        MMC_REST_NAMESPACE,
        '/terms',
        array(
            'methods' => 'GET',
            'callback' => 'mmc_rest_terms',
            'permission_callback' => 'mmc_rest_permission_check',
        )
    );
}

function mmc_rest_permission_check(WP_REST_Request $request) {
    $settings = mmc_get_settings();
    $token = mmc_extract_request_token($request);

    if (empty($settings['connection_token']) || empty($token)) {
        return new WP_Error('mmc_forbidden', 'Missing connector token.', array('status' => 403));
    }

    if (!hash_equals($settings['connection_token'], $token)) {
        return new WP_Error('mmc_forbidden', 'Invalid connector token.', array('status' => 403));
    }

    return true;
}

function mmc_rest_ping() {
    $settings = mmc_get_settings();

    return rest_ensure_response(array(
        'ok' => true,
        'site' => array(
            'name' => $settings['site_name'],
            'url' => $settings['site_url'],
            'rest_url' => $settings['rest_url'],
            'admin_url' => $settings['admin_url'],
            'wp_version' => $settings['wp_version'],
            'plugin_version' => $settings['plugin_version'],
            'connection_state' => $settings['connection_state'],
            'project_name' => $settings['project_name'],
        ),
    ));
}

function mmc_rest_capabilities() {
    $woocommerce_active = class_exists('WooCommerce');

    // Feature flags describe what the SaaS may actually read, so they are keyed
    // off WooCommerce rather than hardcoded. Orders, customers and coupons live
    // in the store, not in WordPress: without WooCommerce the corresponding
    // endpoints are unreachable, so reporting them available would send the
    // merchant through setup for data we cannot read.
    $features = array(
        'posts' => true,
        'pages' => true,
        'media' => true,
        'categories' => true,
        'products' => $woocommerce_active,
        'variations' => $woocommerce_active,
        'productImages' => $woocommerce_active,
        'seo' => true,
        'orders' => $woocommerce_active,
        'customers' => $woocommerce_active,
        'coupons' => $woocommerce_active,
    );

    return rest_ensure_response(array(
        'pluginVersion' => MMC_VERSION,
        'wordpressVersion' => get_bloginfo('version'),
        'phpVersion' => PHP_VERSION,
        'woocommerce' => array(
            'active' => $woocommerce_active,
            'version' => $woocommerce_active && defined('WC_VERSION') ? WC_VERSION : null,
        ),
        'features' => $features,
        'seoPlugins' => array(
            'yoast' => defined('WPSEO_VERSION'),
            'rankMath' => defined('RANK_MATH_VERSION'),
            'allInOneSeo' => defined('AIOSEO_VERSION'),
        ),
    ));
}

function mmc_rest_url_inventory(WP_REST_Request $request) {
    $resource = sanitize_key($request->get_param('resource') ?: 'posts');
    $allowed = array('posts', 'pages', 'media', 'categories');
    if (!in_array($resource, $allowed, true)) {
        return new WP_Error('mmc_invalid_resource', 'Unsupported URL inventory resource.', array('status' => 400));
    }

    $page = max(1, absint($request->get_param('page') ?: 1));
    $per_page = min(200, max(1, absint($request->get_param('per_page') ?: 100)));

    if ($resource === 'media') {
        $request->set_param('page', $page);
        $request->set_param('per_page', $per_page);
        $response = mmc_rest_media($request);
        $payload = $response->get_data();
        $items = array_map('mmc_format_url_inventory_item', $payload['items'] ?: array());
    } elseif ($resource === 'categories') {
        $request->set_param('page', $page);
        $request->set_param('per_page', $per_page);
        $request->set_param('taxonomy', 'category');
        $response = mmc_rest_terms($request);
        $payload = $response->get_data();
        $items = array();
        foreach (($payload['items'] ?: array()) as $term) {
            $items[] = array(
                'sourceId' => (string) $term['id'],
                'resource' => 'categories',
                'url' => get_term_link($term['id'], 'category'),
                'path' => get_term_link($term['id'], 'category'),
                'slug' => $term['slug'],
                'modifiedAt' => null,
            );
        }
    } else {
        $request->set_param('page', $page);
        $request->set_param('per_page', $per_page);
        $request->set_param('post_type', $resource === 'posts' ? 'post' : 'page');
        $response = mmc_rest_posts($request);
        $payload = $response->get_data();
        $items = array_map('mmc_format_url_inventory_item', $payload['items'] ?: array());
    }

    return rest_ensure_response(array(
        'items' => $items,
        'pagination' => $payload['pagination'] ?? array('page' => $page, 'per_page' => $per_page, 'total_pages' => 1),
    ));
}

function mmc_format_url_inventory_item($item) {
    $url = !empty($item['permalink']) ? $item['permalink'] : (!empty($item['url']) ? $item['url'] : '');
    $path = $url ? wp_parse_url($url, PHP_URL_PATH) : '';

    return array(
        'sourceId' => (string) ($item['id'] ?? ''),
        'resource' => !empty($item['type']) ? $item['type'] : 'media',
        'url' => $url,
        'path' => is_string($path) ? untrailingslashit($path) : '',
        'slug' => (string) ($item['slug'] ?? ''),
        'modifiedAt' => $item['modified_gmt'] ?? null,
    );
}

function mmc_rest_site_info() {
    $settings = mmc_get_settings();

    return rest_ensure_response(array(
        'name' => $settings['site_name'],
        'url' => $settings['site_url'],
        'rest_url' => $settings['rest_url'],
        'admin_url' => $settings['admin_url'],
        'wp_version' => $settings['wp_version'],
        'plugin_version' => $settings['plugin_version'],
        'timezone' => wp_timezone_string(),
        'locale' => determine_locale(),
        'connection_state' => $settings['connection_state'],
        'project_name' => $settings['project_name'],
    ));
}

function mmc_rest_posts(WP_REST_Request $request) {
    $post_type = sanitize_key($request->get_param('post_type') ?: 'post');
    $paged = max(1, absint($request->get_param('page') ?: 1));
    $per_page = min(100, max(1, absint($request->get_param('per_page') ?: 50)));

    $query = new WP_Query(array(
        'post_type' => $post_type,
        'post_status' => array('publish', 'future', 'draft', 'pending', 'private'),
        'posts_per_page' => $per_page,
        'paged' => $paged,
        'orderby' => 'ID',
        'order' => 'ASC',
        'ignore_sticky_posts' => true,
        'no_found_rows' => false,
    ));

    $items = array();

    foreach ($query->posts as $post) {
        $items[] = mmc_format_post($post);
    }

    return rest_ensure_response(array(
        'items' => $items,
        'pagination' => array(
            'page' => $paged,
            'per_page' => $per_page,
            'total' => (int) $query->found_posts,
            'total_pages' => (int) $query->max_num_pages,
        ),
    ));
}

function mmc_rest_pages(WP_REST_Request $request) {
    $request->set_param('post_type', 'page');
    return mmc_rest_posts($request);
}

function mmc_rest_media(WP_REST_Request $request) {
    $paged = max(1, absint($request->get_param('page') ?: 1));
    $per_page = min(100, max(1, absint($request->get_param('per_page') ?: 50)));

    $query = new WP_Query(array(
        'post_type' => 'attachment',
        'post_status' => 'inherit',
        'posts_per_page' => $per_page,
        'paged' => $paged,
        'orderby' => 'ID',
        'order' => 'ASC',
        'post_mime_type' => 'image',
        'ignore_sticky_posts' => true,
        'no_found_rows' => false,
    ));

    $items = array();

    foreach ($query->posts as $post) {
        $items[] = mmc_format_attachment($post);
    }

    return rest_ensure_response(array(
        'items' => $items,
        'pagination' => array(
            'page' => $paged,
            'per_page' => $per_page,
            'total' => (int) $query->found_posts,
            'total_pages' => (int) $query->max_num_pages,
        ),
    ));
}

function mmc_rest_terms(WP_REST_Request $request) {
    $taxonomy = sanitize_key($request->get_param('taxonomy') ?: 'category');
    $per_page = min(200, max(1, absint($request->get_param('per_page') ?: 100)));
    $paged = max(1, absint($request->get_param('page') ?: 1));

    $terms = get_terms(array(
        'taxonomy' => $taxonomy,
        'hide_empty' => false,
        'number' => $per_page,
        'offset' => ($paged - 1) * $per_page,
        'orderby' => 'term_id',
        'order' => 'ASC',
    ));

    if (is_wp_error($terms)) {
        return new WP_Error('mmc_terms_error', $terms->get_error_message(), array('status' => 500));
    }

    $items = array();

    foreach ($terms as $term) {
        $items[] = array(
            'id' => $term->term_id,
            'taxonomy' => $term->taxonomy,
            'name' => $term->name,
            'slug' => $term->slug,
            'description' => $term->description,
            'parent' => (int) $term->parent,
            'count' => (int) $term->count,
        );
    }

    return rest_ensure_response(array(
        'items' => $items,
        'pagination' => array(
            'page' => $paged,
            'per_page' => $per_page,
            'total' => count(get_terms(array(
                'taxonomy' => $taxonomy,
                'hide_empty' => false,
                'fields' => 'ids',
            ))),
        ),
    ));
}

function mmc_format_post(WP_Post $post) {
    $taxonomies = get_object_taxonomies($post->post_type, 'names');
    $terms = array();

    foreach ($taxonomies as $taxonomy) {
        $taxonomy_terms = wp_get_post_terms($post->ID, $taxonomy, array('fields' => 'all'));
        $terms[$taxonomy] = array_map(function ($term) {
            return array(
                'id' => $term->term_id,
                'taxonomy' => $term->taxonomy,
                'name' => $term->name,
                'slug' => $term->slug,
            );
        }, $taxonomy_terms);
    }

    return array(
        'id' => $post->ID,
        'type' => $post->post_type,
        'status' => $post->post_status,
        'title' => get_the_title($post),
        'slug' => $post->post_name,
        'content' => apply_filters('the_content', $post->post_content),
        'excerpt' => get_the_excerpt($post),
        'date_gmt' => get_post_time('c', true, $post),
        'modified_gmt' => get_post_modified_time('c', true, $post),
        'author' => array(
            'id' => (int) $post->post_author,
            'name' => get_the_author_meta('display_name', $post->post_author),
        ),
        'permalink' => get_permalink($post),
        'featured_image' => get_the_post_thumbnail_url($post, 'full'),
        'meta' => get_post_meta($post->ID),
        'terms' => $terms,
    );
}

function mmc_format_attachment(WP_Post $post) {
    return array(
        'id' => $post->ID,
        'title' => get_the_title($post),
        'slug' => $post->post_name,
        'status' => $post->post_status,
        'mime_type' => get_post_mime_type($post),
        'url' => wp_get_attachment_url($post->ID),
        'alt' => get_post_meta($post->ID, '_wp_attachment_image_alt', true),
        'caption' => $post->post_excerpt,
        'description' => $post->post_content,
        'metadata' => wp_get_attachment_metadata($post->ID),
    );
}

function mmc_extract_request_token(WP_REST_Request $request) {
    $header_token = $request->get_header('x-migration-master-token');
    if (!empty($header_token)) {
        return trim($header_token);
    }

    $auth = $request->get_header('authorization');
    if (!empty($auth) && stripos($auth, 'Bearer ') === 0) {
        return trim(substr($auth, 7));
    }

    $query_token = $request->get_param('token');
    if (!empty($query_token)) {
        return trim($query_token);
    }

    return '';
}

function mmc_normalize_url($value) {
    $value = trim((string) $value);
    if (empty($value)) {
        return '';
    }

    $value = preg_replace('#^https?://#i', 'https://', $value);

    return untrailingslashit($value);
}

/**
 * Generates a new WooCommerce REST API key pair (read-only) and stores it,
 * mimicking WooCommerce's own admin "Add key" flow.
 *
 * @param int $user_id WordPress user ID the key is attributed to (should have manage_woocommerce capability).
 * @return array|WP_Error ['consumer_key' => 'ck_...', 'consumer_secret' => 'cs_...'] or WP_Error on failure.
 */
function mmc_generate_woocommerce_keys($user_id) {
    if (!class_exists('WooCommerce')) {
        return new WP_Error('mmc_woo_missing', 'WooCommerce is not active on this site.');
    }

    if (!function_exists('wc_rand_hash') || !function_exists('wc_api_hash')) {
        return new WP_Error('mmc_woo_internal_missing', 'Required WooCommerce internal functions are unavailable.');
    }

    global $wpdb;

    $consumer_key    = 'ck_' . wc_rand_hash();
    $consumer_secret = 'cs_' . wc_rand_hash();

    $result = $wpdb->insert(
        $wpdb->prefix . 'woocommerce_api_keys',
        array(
            'user_id'         => absint($user_id),
            'description'     => 'Migration Master Connector (auto-generated)',
            'permissions'     => 'read',
            'consumer_key'    => wc_api_hash($consumer_key),
            'consumer_secret' => $consumer_secret,
            'truncated_key'   => substr($consumer_key, -7),
        ),
        array('%d', '%s', '%s', '%s', '%s', '%s')
    );

    if (!$result) {
        return new WP_Error('mmc_woo_key_insert_failed', 'Failed to insert WooCommerce API key: ' . $wpdb->last_error);
    }

    // Return plaintext values — WooCommerce only stores the hashed key,
    // so this is the ONLY moment the plaintext consumer_key is available.
    return array(
        'consumer_key'    => $consumer_key,
        'consumer_secret' => $consumer_secret,
    );
}

/**
 * Picks a suitable admin user to attribute the generated API key to.
 */
function mmc_get_admin_user_id() {
    $admins = get_users(array('role' => 'administrator', 'number' => 1, 'orderby' => 'ID'));
    return !empty($admins) ? $admins[0]->ID : 1;
}