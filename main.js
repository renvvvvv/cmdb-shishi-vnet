import { bitable } from '@lark-base-open/js-sdk';
import { DataAPI, DataTransformer, API_PRESETS } from './api.js';

// 全局状态
let state = {
  table: null,
  selection: null,
  isSyncing: false,
  isPaused: false,
  api: null,
  syncProgress: null, // 同步进度信息
  config: {
    tableUrl: '',
    tableId: '',
    tableType: '',
    appId: '',
    appSecret: '',
    apiUrl: 'http://localhost:3001',
    authHeader: 'Basic dGVjaG5pcXVlX2NlbnRlcjoyMVZpYW5ldEBWbmV0LmNvbQ==',
    queryColumn: '查询id',
    syncMode: 'single', // 'single' 或 'multiple'
    targetTableId: '', // 多测点模式的目标表格ID
    pointDelimiter: ',', // 测点分隔符
    pointDelay: 200 // 测点请求延时
  }
};

// 初始化
async function init() {
  try {
    // 获取当前表格
    state.table = await bitable.base.getActiveTable();
    state.selection = await bitable.base.getSelection();
    
    // 检测表格类型
    await detectTableType();
    
    // 加载字段列表
    await loadFieldList();
    
    // 加载表格列表（用于多测点模式）
    await loadTableList();
    
    // 加载配置
    loadConfig();
    
    // 初始化 API
    state.api = new DataAPI({
      baseUrl: state.config.apiUrl,
      authHeader: state.config.authHeader
    });
    
    // 绑定事件
    bindEvents();
    
    // 检查是否有保存的进度
    const savedProgress = localStorage.getItem('syncProgress');
    if (savedProgress) {
      const progress = JSON.parse(savedProgress);
      log(`发现未完成的同步任务 (${progress.currentIndex}/${progress.total})`, 'info');
      log('点击"继续"按钮可以从上次位置继续同步', 'info');
      document.getElementById('resumeSync').disabled = false;
    }
    
    log('插件初始化成功', 'success');
    log(`API 地址: ${state.config.apiUrl}`, 'info');
    log(`使用${state.config.apiUrl.includes('localhost') ? '代理服务器' : '直连'}模式`, 'info');
  } catch (error) {
    log(`初始化失败: ${error.message}`, 'error');
  }
}

// 加载字段列表
async function loadFieldList() {
  try {
    const fieldList = await state.table.getFieldMetaList();
    const select = document.getElementById('queryColumnSelect');
    
    // 清空现有选项
    select.innerHTML = '<option value="">-- 选择字段 --</option>';
    
    // 添加字段选项
    fieldList.forEach(field => {
      const option = document.createElement('option');
      option.value = field.name;
      option.textContent = field.name;
      select.appendChild(option);
    });
    
    log(`已加载 ${fieldList.length} 个字段`, 'info');
  } catch (error) {
    log(`加载字段列表失败: ${error.message}`, 'error');
  }
}

// 加载表格列表（用于多测点模式）
async function loadTableList() {
  try {
    const tableList = await bitable.base.getTableMetaList();
    const select = document.getElementById('targetTableSelect');
    
    // 清空现有选项
    select.innerHTML = '<option value="">-- 选择目标表格 --</option>';
    
    // 添加表格选项
    tableList.forEach(table => {
      const option = document.createElement('option');
      option.value = table.id;
      option.textContent = `${table.name} (${table.id})`;
      select.appendChild(option);
    });
    
    log(`已加载 ${tableList.length} 个表格`, 'info');
  } catch (error) {
    log(`加载表格列表失败: ${error.message}`, 'error');
  }
}

// 解析表格 URL
function parseTableUrl(url) {
  if (!url) return null;
  
  try {
    // Base 表格格式: https://xxx.feishu.cn/base/xxxxx?table=tblxxxx
    // Wiki 表格格式: https://xxx.feishu.cn/wiki/xxxxx
    
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    
    let type = '';
    let tableId = '';
    let baseId = '';
    
    if (pathname.includes('/base/')) {
      type = 'base';
      const matches = pathname.match(/\/base\/([^/?]+)/);
      if (matches) {
        baseId = matches[1];
      }
      // 从 URL 参数获取 table ID
      tableId = urlObj.searchParams.get('table') || '';
    } else if (pathname.includes('/wiki/')) {
      type = 'wiki';
      const matches = pathname.match(/\/wiki\/([^/?]+)/);
      if (matches) {
        tableId = matches[1];
      }
    }
    
    return {
      type,
      tableId,
      baseId,
      isValid: !!(type && (tableId || baseId))
    };
  } catch (error) {
    return null;
  }
}

// 检测表格类型（base 或 wiki）
async function detectTableType() {
  try {
    const baseInfo = await bitable.base.getBaseInfo();
    const type = baseInfo.type || 'base';
    const tableId = state.table ? await state.table.getId() : '';
    
    state.config.tableType = type;
    state.config.tableId = tableId;
    
    document.getElementById('tableType').textContent = type === 'base' ? 'Base 多维表格' : 'Wiki 多维表格';
    document.getElementById('tableId').textContent = tableId || '-';
  } catch (error) {
    document.getElementById('tableType').textContent = '未知类型';
    document.getElementById('tableId').textContent = '-';
  }
}

// 加载配置
function loadConfig() {
  const saved = localStorage.getItem('syncPluginConfig');
  if (saved) {
    const config = JSON.parse(saved);
    
    // 强制检查并修复 API 地址
    if (config.apiUrl && config.apiUrl.includes('digitaltwin.meta42.indc.vnet.com')) {
      console.warn('检测到旧的 API 地址，自动修复为代理服务器地址');
      config.apiUrl = 'http://localhost:3001';
      localStorage.setItem('syncPluginConfig', JSON.stringify(config));
      log('已自动修复 API 地址为代理服务器', 'info');
    }
    
    state.config = { ...state.config, ...config };
    document.getElementById('appId').value = state.config.appId || '';
    document.getElementById('appSecret').value = state.config.appSecret || '';
    document.getElementById('apiUrl').value = state.config.apiUrl || '';
    document.getElementById('authHeader').value = state.config.authHeader || '';
    document.getElementById('queryColumn').value = state.config.queryColumn || '';
    
    // 加载同步模式
    const syncMode = state.config.syncMode || 'single';
    document.querySelector(`input[name="syncMode"][value="${syncMode}"]`).checked = true;
    if (syncMode === 'multiple') {
      document.getElementById('multiplePointConfig').style.display = 'block';
      document.getElementById('targetTableId').value = state.config.targetTableId || '';
      document.getElementById('pointDelimiter').value = state.config.pointDelimiter || ',';
      document.getElementById('pointDelay').value = state.config.pointDelay || 200;
    }
    
    // 同步下拉框选择
    const queryColumn = state.config.queryColumn || '';
    if (queryColumn) {
      const select = document.getElementById('queryColumnSelect');
      const option = Array.from(select.options).find(opt => opt.value === queryColumn);
      if (option) {
        select.value = queryColumn;
      }
    }
    
    // 同步目标表格下拉框选择
    const targetTableId = state.config.targetTableId || '';
    if (targetTableId) {
      const targetSelect = document.getElementById('targetTableSelect');
      const targetOption = Array.from(targetSelect.options).find(opt => opt.value === targetTableId);
      if (targetOption) {
        targetSelect.value = targetTableId;
      }
    }
  }
  
  // 确保使用代理服务器
  if (!state.config.apiUrl || state.config.apiUrl.includes('digitaltwin.meta42.indc.vnet.com')) {
    state.config.apiUrl = 'http://localhost:3001';
    document.getElementById('apiUrl').value = 'http://localhost:3001';
    log('使用代理服务器地址: http://localhost:3001', 'info');
  }
}

// 保存配置
function saveConfig() {
  // 获取同步模式
  const syncMode = document.querySelector('input[name="syncMode"]:checked').value;
  
  state.config.syncMode = syncMode;
  state.config.appId = document.getElementById('appId').value;
  state.config.appSecret = document.getElementById('appSecret').value;
  state.config.apiUrl = document.getElementById('apiUrl').value;
  state.config.authHeader = document.getElementById('authHeader').value;
  state.config.queryColumn = document.getElementById('queryColumn').value;
  
  // 多测点模式配置
  if (syncMode === 'multiple') {
    state.config.targetTableId = document.getElementById('targetTableId').value;
    state.config.pointDelimiter = document.getElementById('pointDelimiter').value || ',';
    state.config.pointDelay = parseInt(document.getElementById('pointDelay').value) || 200;
  }
  
  // 更新 API 配置
  if (state.api) {
    state.api.updateConfig({
      baseUrl: state.config.apiUrl,
      authHeader: state.config.authHeader
    });
  }
  
  localStorage.setItem('syncPluginConfig', JSON.stringify(state.config));
  log('配置已保存', 'success');
  
  if (syncMode === 'multiple') {
    log(`多测点模式 - 目标表格: ${state.config.targetTableId || '未设置'}`, 'info');
    log(`分隔符: "${state.config.pointDelimiter}", 延时: ${state.config.pointDelay}ms`, 'info');
  }
}

// 绑定事件
function bindEvents() {
  document.getElementById('saveConfig').addEventListener('click', saveConfig);
  document.getElementById('startSync').addEventListener('click', startSync);
  document.getElementById('stopSync').addEventListener('click', stopSync);
  document.getElementById('pauseSync').addEventListener('click', pauseSync);
  document.getElementById('resumeSync').addEventListener('click', resumeSync);
  document.getElementById('confirmTableSwitch').addEventListener('click', confirmTableSwitch);
  document.getElementById('cancelTableSwitch').addEventListener('click', cancelTableSwitch);
  
  // 换表对话框中的下拉框和输入框联动
  document.getElementById('newTargetTableSelect').addEventListener('change', (e) => {
    const selectedTableId = e.target.value;
    if (selectedTableId) {
      document.getElementById('newTargetTableId').value = selectedTableId;
    }
  });
  
  document.getElementById('newTargetTableId').addEventListener('input', (e) => {
    if (e.target.value) {
      document.getElementById('newTargetTableSelect').value = '';
    }
  });
  
  // 下拉框选择字段时，自动填入输入框
  document.getElementById('queryColumnSelect').addEventListener('change', (e) => {
    const selectedField = e.target.value;
    if (selectedField) {
      document.getElementById('queryColumn').value = selectedField;
      log(`已选择字段: ${selectedField}`, 'info');
    }
  });
  
  // 输入框修改时，清除下拉框选择
  document.getElementById('queryColumn').addEventListener('input', (e) => {
    if (e.target.value) {
      document.getElementById('queryColumnSelect').value = '';
    }
  });
  
  // 目标表格下拉框选择
  document.getElementById('targetTableSelect').addEventListener('change', (e) => {
    const selectedTableId = e.target.value;
    if (selectedTableId) {
      document.getElementById('targetTableId').value = selectedTableId;
      log(`已选择目标表格: ${selectedTableId}`, 'info');
    }
  });
  
  // 目标表格输入框修改时，清除下拉框选择
  document.getElementById('targetTableId').addEventListener('input', (e) => {
    if (e.target.value) {
      document.getElementById('targetTableSelect').value = '';
    }
  });
  
  // 同步模式切换
  document.querySelectorAll('input[name="syncMode"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
      const mode = e.target.value;
      const multipleConfig = document.getElementById('multiplePointConfig');
      if (mode === 'multiple') {
        multipleConfig.style.display = 'block';
        log('已切换到多测点模式', 'info');
      } else {
        multipleConfig.style.display = 'none';
        log('已切换到单测点模式', 'info');
      }
    });
  });
}

// 开始同步
async function startSync() {
  if (state.isSyncing) return;
  
  state.isSyncing = true;
  state.isPaused = false;
  document.getElementById('startSync').disabled = true;
  document.getElementById('stopSync').disabled = false;
  document.getElementById('pauseSync').disabled = false;
  document.getElementById('resumeSync').disabled = true;
  
  updateStatus('同步中...');
  log('开始数据拉取', 'info');
  
  try {
    await performSync();
  } catch (error) {
    log(`同步失败: ${error.message}`, 'error');
  } finally {
    if (!state.isPaused) {
      stopSync();
    }
  }
}

// 停止同步
function stopSync() {
  state.isSyncing = false;
  state.isPaused = false;
  state.syncProgress = null;
  document.getElementById('startSync').disabled = false;
  document.getElementById('stopSync').disabled = true;
  document.getElementById('pauseSync').disabled = true;
  document.getElementById('resumeSync').disabled = true;
  updateStatus('已停止');
  
  // 清除保存的进度
  localStorage.removeItem('syncProgress');
  log('同步已停止，进度已清除', 'info');
}

// 暂停同步
function pauseSync() {
  if (!state.isSyncing) return;
  
  state.isPaused = true;
  state.isSyncing = false;
  document.getElementById('startSync').disabled = true;
  document.getElementById('stopSync').disabled = false;
  document.getElementById('pauseSync').disabled = true;
  document.getElementById('resumeSync').disabled = false;
  updateStatus('已暂停');
  
  // 保存进度
  if (state.syncProgress) {
    localStorage.setItem('syncProgress', JSON.stringify(state.syncProgress));
    log(`已暂停，进度已保存 (${state.syncProgress.currentIndex}/${state.syncProgress.total})`, 'info');
  }
  
  // 加载表格列表到换表对话框
  loadTableListForSwitch();
  
  // 显示换表对话框
  document.getElementById('tableSwitchDialog').style.display = 'flex';
  log('如需换表继续，请选择新的目标表格', 'info');
}

// 加载表格列表到换表对话框
async function loadTableListForSwitch() {
  try {
    const tableList = await bitable.base.getTableMetaList();
    const select = document.getElementById('newTargetTableSelect');
    
    // 清空现有选项
    select.innerHTML = '<option value="">-- 选择新表格（或留空使用原表格）--</option>';
    
    // 添加表格选项
    tableList.forEach(table => {
      const option = document.createElement('option');
      option.value = table.id;
      option.textContent = `${table.name} (${table.id})`;
      select.appendChild(option);
    });
  } catch (error) {
    log(`加载表格列表失败: ${error.message}`, 'error');
  }
}

// 继续同步
async function resumeSync() {
  if (state.isSyncing) return;
  
  // 加载保存的进度
  const savedProgress = localStorage.getItem('syncProgress');
  if (!savedProgress) {
    log('没有找到保存的进度', 'error');
    return;
  }
  
  state.syncProgress = JSON.parse(savedProgress);
  log(`恢复进度: ${state.syncProgress.currentIndex}/${state.syncProgress.total}`, 'info');
  
  state.isSyncing = true;
  state.isPaused = false;
  document.getElementById('startSync').disabled = true;
  document.getElementById('stopSync').disabled = false;
  document.getElementById('pauseSync').disabled = false;
  document.getElementById('resumeSync').disabled = true;
  
  updateStatus('继续同步中...');
  
  try {
    await performSync(true); // 传入 true 表示继续模式
  } catch (error) {
    log(`同步失败: ${error.message}`, 'error');
  } finally {
    if (!state.isPaused) {
      stopSync();
    }
  }
}

// 确认换表
async function confirmTableSwitch() {
  const newTargetTableId = document.getElementById('newTargetTableId').value.trim();
  const newTargetTableSelect = document.getElementById('newTargetTableSelect').value;
  
  const finalTableId = newTargetTableId || newTargetTableSelect;
  
  if (finalTableId) {
    log(`准备切换到新表格: ${finalTableId}`, 'info');
    
    // 更新配置
    state.config.targetTableId = finalTableId;
    document.getElementById('targetTableId').value = finalTableId;
    
    // 保存配置
    saveConfig();
    
    log('已切换到新表格', 'success');
  } else {
    log('未填写新表格ID，将继续使用原表格', 'info');
  }
  
  // 隐藏对话框
  document.getElementById('tableSwitchDialog').style.display = 'none';
  document.getElementById('newTargetTableId').value = '';
  document.getElementById('newTargetTableSelect').value = '';
}

// 取消换表
function cancelTableSwitch() {
  document.getElementById('tableSwitchDialog').style.display = 'none';
  document.getElementById('newTargetTableId').value = '';
  document.getElementById('newTargetTableSelect').value = '';
  log('已取消换表', 'info');
}

// 执行同步
async function performSync(isResume = false) {
  const syncMode = state.config.syncMode || 'single';
  
  if (syncMode === 'multiple') {
    await performMultiplePointSync(isResume);
  } else {
    await performSinglePointSync(isResume);
  }
}

// 单测点模式同步
async function performSinglePointSync(isResume = false) {
  // 获取所有字段
  const fieldList = await state.table.getFieldMetaList();
  
  // 查找"查询id"列
  const queryField = fieldList.find(f => f.name === state.config.queryColumn);
  if (!queryField) {
    throw new Error(`未找到列: ${state.config.queryColumn}`);
  }
  
  // 获取所有记录
  const recordIdList = await state.table.getRecordIdList();
  const total = recordIdList.length;
  let successCount = 0;
  let failCount = 0;
  
  // 确定起始位置
  let startIndex = 0;
  if (isResume && state.syncProgress) {
    startIndex = state.syncProgress.currentIndex;
    successCount = state.syncProgress.successCount || 0;
    failCount = state.syncProgress.failCount || 0;
    log(`从第 ${startIndex + 1} 条记录继续`, 'info');
  } else {
    log(`找到 ${total} 条记录`, 'info');
  }
  
  // 初始化进度
  if (!state.syncProgress) {
    state.syncProgress = {
      mode: 'single',
      total: total,
      currentIndex: startIndex,
      successCount: successCount,
      failCount: failCount
    };
  }
  
  // 逐条处理
  for (let i = startIndex; i < recordIdList.length && state.isSyncing; i++) {
    const recordId = recordIdList[i];
    
    // 更新进度
    state.syncProgress.currentIndex = i;
    
    try {
      // 读取查询ID
      const cellValue = await state.table.getCellValue(queryField.id, recordId);
      const queryId = extractQueryId(cellValue);
      
      if (!queryId) {
        log(`记录 ${i + 1}: 查询ID为空，跳过`, 'info');
        continue;
      }
      
      // 延时 100ms
      await sleep(100);
      
      // 查询数据
      const data = await fetchData([queryId]);
      
      // 延时 100ms
      await sleep(100);
      
      // 写入数据（包含错误处理）
      const writeResult = await writeData(recordId, queryId, data);
      
      if (writeResult.success) {
        successCount++;
        state.syncProgress.successCount = successCount;
        log(`记录 ${i + 1}/${total}: ${queryId} - 成功`, 'success');
      } else {
        failCount++;
        state.syncProgress.failCount = failCount;
        log(`记录 ${i + 1}/${total}: ${queryId} - 失败: ${writeResult.error}`, 'error');
      }
    } catch (error) {
      failCount++;
      state.syncProgress.failCount = failCount;
      log(`记录 ${i + 1}/${total}: 失败 - ${error.message}`, 'error');
    }
    
    // 更新进度
    updateProgress(i + 1, total, successCount, failCount);
    
    // 保存进度（每10条保存一次）
    if ((i + 1) % 10 === 0) {
      localStorage.setItem('syncProgress', JSON.stringify(state.syncProgress));
    }
  }
  
  log(`同步完成！成功: ${successCount}, 失败: ${failCount}`, 'success');
}

// 多测点模式同步
async function performMultiplePointSync(isResume = false) {
  // 验证目标表格ID
  if (!state.config.targetTableId) {
    throw new Error('多测点模式需要配置目标表格ID');
  }
  
  // 获取目标表格
  let targetTable;
  try {
    log(`正在连接目标表格: ${state.config.targetTableId}`, 'info');
    
    // 尝试多种方式获取表格
    try {
      // 方式1: 直接通过 Table ID 获取
      targetTable = await bitable.base.getTable(state.config.targetTableId);
      log(`✓ 已连接到目标表格 (方式1)`, 'success');
    } catch (e1) {
      log(`方式1失败: ${e1.message}`, 'info');
      
      try {
        // 方式2: 获取所有表格，然后查找
        const tableList = await bitable.base.getTableMetaList();
        log(`当前 Base 中共有 ${tableList.length} 个表格`, 'info');
        
        const targetMeta = tableList.find(t => t.id === state.config.targetTableId);
        if (targetMeta) {
          targetTable = await bitable.base.getTable(targetMeta.id);
          log(`✓ 已连接到目标表格 (方式2): ${targetMeta.name}`, 'success');
        } else {
          // 列出所有可用的表格ID
          log('可用的表格列表:', 'info');
          tableList.forEach(t => {
            log(`  - ${t.name}: ${t.id}`, 'info');
          });
          throw new Error('未找到指定的目标表格ID');
        }
      } catch (e2) {
        log(`方式2失败: ${e2.message}`, 'error');
        throw new Error(`无法获取目标表格。请检查：1) Table ID 是否正确 2) 是否在同一个 Base 中 3) 是否有访问权限`);
      }
    }
  } catch (error) {
    throw new Error(`无法获取目标表格: ${error.message}`);
  }
  
  // 获取已完成的测点列表（用于断点续传）
  let completedDeviceIds = new Set();
  if (isResume) {
    try {
      const targetFieldList = await targetTable.getFieldMetaList();
      const deviceIdField = targetFieldList.find(f => f.name === 'device_id');
      
      if (deviceIdField) {
        const targetRecordIds = await targetTable.getRecordIdList();
        for (const recordId of targetRecordIds) {
          const cellValue = await targetTable.getCellValue(deviceIdField.id, recordId);
          if (cellValue) {
            const deviceId = typeof cellValue === 'string' ? cellValue : String(cellValue);
            completedDeviceIds.add(deviceId.trim());
          }
        }
        log(`已完成 ${completedDeviceIds.size} 个测点，将跳过这些测点`, 'info');
      }
    } catch (error) {
      log(`读取已完成测点失败: ${error.message}`, 'error');
    }
  }
  
  // 获取当前表格（源表格）的字段
  const fieldList = await state.table.getFieldMetaList();
  
  // 查找"查询id"列
  const queryField = fieldList.find(f => f.name === state.config.queryColumn);
  if (!queryField) {
    throw new Error(`未找到列: ${state.config.queryColumn}`);
  }
  
  // 获取所有记录
  const recordIdList = await state.table.getRecordIdList();
  const total = recordIdList.length;
  let successCount = 0;
  let failCount = 0;
  let totalPoints = 0;
  let skippedPoints = 0;
  
  // 确定起始位置
  let startIndex = 0;
  if (isResume && state.syncProgress) {
    startIndex = state.syncProgress.currentIndex;
    successCount = state.syncProgress.successCount || 0;
    failCount = state.syncProgress.failCount || 0;
    totalPoints = state.syncProgress.totalPoints || 0;
    log(`从第 ${startIndex + 1} 条记录继续`, 'info');
  } else {
    log(`找到 ${total} 条记录（多测点模式）`, 'info');
  }
  
  log(`分隔符: "${state.config.pointDelimiter}", 延时: ${state.config.pointDelay}ms`, 'info');
  
  // 初始化进度
  if (!state.syncProgress) {
    state.syncProgress = {
      mode: 'multiple',
      total: total,
      currentIndex: startIndex,
      successCount: successCount,
      failCount: failCount,
      totalPoints: totalPoints
    };
  }
  
  // 逐条处理
  for (let i = startIndex; i < recordIdList.length && state.isSyncing; i++) {
    const recordId = recordIdList[i];
    
    // 更新进度
    state.syncProgress.currentIndex = i;
    
    try {
      // 读取查询ID
      const cellValue = await state.table.getCellValue(queryField.id, recordId);
      const queryIds = extractMultipleQueryIds(cellValue, state.config.pointDelimiter);
      
      if (!queryIds || queryIds.length === 0) {
        log(`记录 ${i + 1}: 查询ID为空，跳过`, 'info');
        continue;
      }
      
      log(`记录 ${i + 1}/${total}: 发现 ${queryIds.length} 个测点`, 'info');
      totalPoints += queryIds.length;
      state.syncProgress.totalPoints = totalPoints;
      
      // 逐个测点处理
      for (let j = 0; j < queryIds.length && state.isSyncing; j++) {
        const queryId = queryIds[j];
        
        // 检查是否已完成
        if (completedDeviceIds.has(queryId)) {
          skippedPoints++;
          log(`  测点 ${j + 1}/${queryIds.length}: ${queryId} - 已完成，跳过`, 'info');
          continue;
        }
        
        try {
          // 延时
          await sleep(state.config.pointDelay);
          
          // 查询数据
          const data = await fetchData([queryId]);
          
          // 延时
          await sleep(state.config.pointDelay);
          
          // 写入到目标表格（包含错误信息）
          const writeResult = await writeDataToTargetTable(targetTable, queryId, data);
          
          if (writeResult.success) {
            successCount++;
            state.syncProgress.successCount = successCount;
            completedDeviceIds.add(queryId); // 添加到已完成列表
            log(`  测点 ${j + 1}/${queryIds.length}: ${queryId} - 成功`, 'success');
          } else {
            failCount++;
            state.syncProgress.failCount = failCount;
            log(`  测点 ${j + 1}/${queryIds.length}: ${queryId} - 失败: ${writeResult.error}`, 'error');
          }
        } catch (error) {
          failCount++;
          state.syncProgress.failCount = failCount;
          log(`  测点 ${j + 1}/${queryIds.length}: ${queryId} - 失败: ${error.message}`, 'error');
          
          // 即使出错也写入记录，标记为失败
          try {
            await writeDataToTargetTable(targetTable, queryId, null, error.message);
          } catch (writeError) {
            log(`    无法写入失败记录: ${writeError.message}`, 'error');
          }
        }
      }
    } catch (error) {
      failCount++;
      state.syncProgress.failCount = failCount;
      log(`记录 ${i + 1}/${total}: 失败 - ${error.message}`, 'error');
    }
    
    // 更新进度
    updateProgress(i + 1, total, successCount, failCount);
    
    // 保存进度（每条记录保存一次）
    localStorage.setItem('syncProgress', JSON.stringify(state.syncProgress));
  }
  
  if (skippedPoints > 0) {
    log(`跳过了 ${skippedPoints} 个已完成的测点`, 'info');
  }
  log(`同步完成！总测点: ${totalPoints}, 成功: ${successCount}, 失败: ${failCount}, 跳过: ${skippedPoints}`, 'success');
}

// 提取多个查询ID（逗号分隔）
function extractMultipleQueryIds(cellValue, delimiter = ',') {
  if (!cellValue) return [];
  
  let rawValue;
  if (typeof cellValue === 'string') {
    rawValue = cellValue;
  } else if (Array.isArray(cellValue) && cellValue.length > 0) {
    rawValue = cellValue[0].text || cellValue[0];
  } else {
    rawValue = String(cellValue);
  }
  
  // 按分隔符拆分
  const ids = rawValue.split(delimiter)
    .map(id => DataTransformer.cleanDeviceId(id))
    .filter(id => id && id.length > 0);
  
  return ids;
}

// 提取查询ID
function extractQueryId(cellValue) {
  if (!cellValue) return null;
  
  let rawId;
  if (typeof cellValue === 'string') {
    rawId = cellValue;
  } else if (Array.isArray(cellValue) && cellValue.length > 0) {
    rawId = cellValue[0].text || cellValue[0];
  } else {
    rawId = String(cellValue);
  }
  
  return DataTransformer.cleanDeviceId(rawId);
}

// 请求数据
async function fetchData(queryIds) {
  return await state.api.queryDeviceData(queryIds);
}

// 写入数据到表格
async function writeData(recordId, queryId, apiData) {
  const parsed = DataTransformer.parseResponse(queryId, apiData);
  
  // 获取或创建字段
  const fieldList = await state.table.getFieldMetaList();
  
  // 查找或创建"reported_value"字段
  let valueField = fieldList.find(f => f.name === 'reported_value');
  if (!valueField) {
    const valueFieldId = await state.table.addField({
      type: 1, // 文本类型
      name: 'reported_value'
    });
    valueField = { id: valueFieldId, name: 'reported_value' };
  }
  
  // 查找或创建"reported_timestamp"字段
  let timestampField = fieldList.find(f => f.name === 'reported_timestamp');
  if (!timestampField) {
    const timestampFieldId = await state.table.addField({
      type: 1, // 文本类型
      name: 'reported_timestamp'
    });
    timestampField = { id: timestampFieldId, name: 'reported_timestamp' };
  }
  
  // 查找或创建"formatted_time"字段（可读时间）
  let formattedTimeField = fieldList.find(f => f.name === 'formatted_time');
  if (!formattedTimeField) {
    const formattedTimeFieldId = await state.table.addField({
      type: 1, // 文本类型
      name: 'formatted_time'
    });
    formattedTimeField = { id: formattedTimeFieldId, name: 'formatted_time' };
  }
  
  // 查找或创建"error_message"字段
  let errorField = fieldList.find(f => f.name === 'error_message');
  if (!errorField) {
    const errorFieldId = await state.table.addField({
      type: 1, // 文本类型
      name: 'error_message'
    });
    errorField = { id: errorFieldId, name: 'error_message' };
  }
  
  // 如果解析失败，写入 null 和错误信息
  if (!parsed.success) {
    await state.table.setCellValue(valueField.id, recordId, 'null');
    await state.table.setCellValue(timestampField.id, recordId, '');
    await state.table.setCellValue(formattedTimeField.id, recordId, '');
    await state.table.setCellValue(errorField.id, recordId, parsed.error || '未返回数据');
    
    return { success: false, error: parsed.error || '未返回数据' };
  }
  
  // 写入成功数据
  await state.table.setCellValue(valueField.id, recordId, parsed.value || 'null');
  await state.table.setCellValue(timestampField.id, recordId, parsed.timestamp || '');
  await state.table.setCellValue(formattedTimeField.id, recordId, parsed.formattedTime || '');
  await state.table.setCellValue(errorField.id, recordId, ''); // 成功时清空错误信息
  
  return { success: true };
}

// 写入数据到目标表格（多测点模式）
async function writeDataToTargetTable(targetTable, queryId, apiData, errorMessage = null) {
  // 如果有错误信息，直接写入失败记录
  if (errorMessage) {
    const fieldList = await targetTable.getFieldMetaList();
    
    // 查找或创建字段
    let deviceIdField = fieldList.find(f => f.name === 'device_id');
    if (!deviceIdField) {
      const deviceIdFieldId = await targetTable.addField({ type: 1, name: 'device_id' });
      deviceIdField = { id: deviceIdFieldId, name: 'device_id' };
    }
    
    let valueField = fieldList.find(f => f.name === 'reported_value');
    if (!valueField) {
      const valueFieldId = await targetTable.addField({ type: 1, name: 'reported_value' });
      valueField = { id: valueFieldId, name: 'reported_value' };
    }
    
    let errorField = fieldList.find(f => f.name === 'error_message');
    if (!errorField) {
      const errorFieldId = await targetTable.addField({ type: 1, name: 'error_message' });
      errorField = { id: errorFieldId, name: 'error_message' };
    }
    
    // 创建失败记录
    await targetTable.addRecord({
      fields: {
        [deviceIdField.id]: queryId,
        [valueField.id]: 'null',
        [errorField.id]: errorMessage
      }
    });
    
    return { success: false, error: errorMessage };
  }
  
  // 正常处理数据
  const parsed = DataTransformer.parseResponse(queryId, apiData);
  
  // 获取目标表格的字段
  const fieldList = await targetTable.getFieldMetaList();
  
  // 查找或创建"device_id"字段
  let deviceIdField = fieldList.find(f => f.name === 'device_id');
  if (!deviceIdField) {
    const deviceIdFieldId = await targetTable.addField({
      type: 1, // 文本类型
      name: 'device_id'
    });
    deviceIdField = { id: deviceIdFieldId, name: 'device_id' };
  }
  
  // 查找或创建"reported_value"字段
  let valueField = fieldList.find(f => f.name === 'reported_value');
  if (!valueField) {
    const valueFieldId = await targetTable.addField({
      type: 1, // 文本类型
      name: 'reported_value'
    });
    valueField = { id: valueFieldId, name: 'reported_value' };
  }
  
  // 查找或创建"reported_timestamp"字段
  let timestampField = fieldList.find(f => f.name === 'reported_timestamp');
  if (!timestampField) {
    const timestampFieldId = await targetTable.addField({
      type: 1, // 文本类型
      name: 'reported_timestamp'
    });
    timestampField = { id: timestampFieldId, name: 'reported_timestamp' };
  }
  
  // 查找或创建"formatted_time"字段
  let formattedTimeField = fieldList.find(f => f.name === 'formatted_time');
  if (!formattedTimeField) {
    const formattedTimeFieldId = await targetTable.addField({
      type: 1, // 文本类型
      name: 'formatted_time'
    });
    formattedTimeField = { id: formattedTimeFieldId, name: 'formatted_time' };
  }
  
  // 查找或创建"error_message"字段（用于记录错误）
  let errorField = fieldList.find(f => f.name === 'error_message');
  if (!errorField) {
    const errorFieldId = await targetTable.addField({
      type: 1, // 文本类型
      name: 'error_message'
    });
    errorField = { id: errorFieldId, name: 'error_message' };
  }
  
  // 如果解析失败，写入失败记录
  if (!parsed.success) {
    await targetTable.addRecord({
      fields: {
        [deviceIdField.id]: queryId,
        [valueField.id]: 'null',
        [errorField.id]: parsed.error || '未返回数据'
      }
    });
    
    return { success: false, error: parsed.error || '未返回数据' };
  }
  
  // 创建成功记录
  const recordId = await targetTable.addRecord({
    fields: {
      [deviceIdField.id]: queryId,
      [valueField.id]: parsed.value || 'null',
      [timestampField.id]: parsed.timestamp || '',
      [formattedTimeField.id]: parsed.formattedTime || '',
      [errorField.id]: '' // 成功时错误信息为空
    }
  });
  
  return { success: true, recordId };
}

// 工具函数
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function updateStatus(status) {
  document.getElementById('status').textContent = status;
}

function updateProgress(current, total, success, fail) {
  document.getElementById('progress').textContent = `${current}/${total}`;
  document.getElementById('successCount').textContent = success;
  document.getElementById('failCount').textContent = fail;
}

function log(message, type = 'info') {
  const logContainer = document.getElementById('logContainer');
  const logItem = document.createElement('div');
  logItem.className = `log-item ${type}`;
  const time = new Date().toLocaleTimeString();
  logItem.textContent = `[${time}] ${message}`;
  logContainer.appendChild(logItem);
  logContainer.scrollTop = logContainer.scrollHeight;
}

// 启动
init();
