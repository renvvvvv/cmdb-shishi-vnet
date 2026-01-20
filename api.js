/**
 * API 请求封装模块
 * 支持内网和外网地址切换，Basic Auth 认证
 */

export class DataAPI {
  constructor(config = {}) {
    this.config = {
      baseUrl: config.baseUrl || 'http://localhost:3001',
      authHeader: config.authHeader || 'Basic dGVjaG5pcXVlX2NlbnRlcjoyMVZpYW5ldEBWbmV0LmNvbQ==',
      timeout: config.timeout || 30000
    };
  }

  /**
   * 更新配置
   */
  updateConfig(config) {
    this.config = { ...this.config, ...config };
  }

  /**
   * 获取 Authorization Header
   */
  getAuthHeader() {
    return this.config.authHeader;
  }

  /**
   * 通用请求方法
   */
  async request(endpoint, options = {}) {
    const url = `${this.config.baseUrl}${endpoint}`;
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': this.getAuthHeader(),
      ...options.headers
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.config.timeout);

    try {
      console.log('API Request:', {
        url,
        method: options.method || 'GET',
        headers,
        body: options.body
      });

      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
        mode: 'cors',
        credentials: 'omit'
      });

      clearTimeout(timeoutId);

      console.log('API Response:', {
        status: response.status,
        statusText: response.statusText,
        ok: response.ok
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('API Error Response:', errorText);
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      console.log('API Response Data:', data);
      return data;
    } catch (error) {
      clearTimeout(timeoutId);
      
      console.error('API Request Failed:', {
        error: error.message,
        name: error.name,
        url
      });
      
      if (error.name === 'AbortError') {
        throw new Error('请求超时');
      }
      
      if (error.message === 'Failed to fetch') {
        throw new Error('网络请求失败，可能是 CORS 跨域问题或网络不通。请检查：1) API 地址是否正确 2) 网络是否可访问 3) 服务器是否支持跨域请求');
      }
      
      throw error;
    }
  }

  /**
   * 查询设备数据
   * @param {string[]} deviceIds - 设备ID数组
   * @returns {Promise<Object>} 设备数据映射
   */
  async queryDeviceData(deviceIds) {
    if (!Array.isArray(deviceIds) || deviceIds.length === 0) {
      throw new Error('设备ID列表不能为空');
    }

    return await this.request('/device_twin/reported/list', {
      method: 'POST',
      body: JSON.stringify(deviceIds)
    });
  }

  /**
   * 批量查询（分批处理）
   * @param {string[]} deviceIds - 设备ID数组
   * @param {number} batchSize - 每批数量
   * @param {Function} onProgress - 进度回调
   * @returns {Promise<Object>} 合并后的结果
   */
  async batchQuery(deviceIds, batchSize = 50, onProgress = null) {
    const results = {};
    const batches = [];

    // 分批
    for (let i = 0; i < deviceIds.length; i += batchSize) {
      batches.push(deviceIds.slice(i, i + batchSize));
    }

    // 逐批查询
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const batchResult = await this.queryDeviceData(batch);
      Object.assign(results, batchResult);

      if (onProgress) {
        onProgress({
          current: i + 1,
          total: batches.length,
          processed: (i + 1) * batchSize,
          totalItems: deviceIds.length
        });
      }

      // 批次间延时
      if (i < batches.length - 1) {
        await this.sleep(100);
      }
    }

    return results;
  }

  /**
   * 测试连接
   */
  async testConnection() {
    try {
      await this.queryDeviceData(['test']);
      return { success: true, message: '连接成功' };
    } catch (error) {
      return { success: false, message: error.message };
    }
  }

  /**
   * 延时工具
   */
  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * 数据转换工具
 */
export class DataTransformer {
  /**
   * 转换时间戳为可读格式
   */
  static formatTimestamp(timestamp) {
    if (!timestamp) return '';
    const date = new Date(parseInt(timestamp) * 1000);
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  /**
   * 验证设备ID格式
   */
  static validateDeviceId(id) {
    if (!id || typeof id !== 'string') return false;
    // 格式：数字.数字.数字...
    return /^[\d.]+$/.test(id.trim());
  }

  /**
   * 清理设备ID
   */
  static cleanDeviceId(id) {
    if (!id) return null;
    return String(id).trim();
  }

  /**
   * 解析 API 响应
   */
  static parseResponse(deviceId, responseData) {
    const data = responseData[deviceId];
    
    if (!data) {
      return {
        success: false,
        value: null,
        timestamp: null,
        formattedTime: null,
        error: '未返回数据'
      };
    }

    return {
      success: true,
      value: data.reported_value,
      timestamp: data.reported_timestamp,
      formattedTime: this.formatTimestamp(data.reported_timestamp),
      error: null
    };
  }
}

/**
 * 预设配置
 */
export const API_PRESETS = {
  internal: {
    name: '内网地址',
    baseUrl: 'http://gateway.meta42.indc.vnet.com/openapi',
    requiresHost: true,
    hostConfig: '192.168.233.91 gateway.meta42.indc.vnet.com'
  },
  external: {
    name: '外网地址',
    baseUrl: 'https://digitaltwin.meta42.indc.vnet.com/openapi',
    requiresHost: false
  }
};
