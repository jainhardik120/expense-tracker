package com.jainhardik120.expensetracker.data.remote

import com.jainhardik120.expensetracker.data.entity.AccountItem
import com.jainhardik120.expensetracker.data.entity.AttachmentMatchBody
import com.jainhardik120.expensetracker.data.entity.AttachmentMatchResponse
import com.jainhardik120.expensetracker.data.entity.CreateAttachmentBody
import com.jainhardik120.expensetracker.data.entity.CreateAttachmentResult
import com.jainhardik120.expensetracker.data.entity.CreateSelfTransferBody
import com.jainhardik120.expensetracker.data.entity.ChartData
import com.jainhardik120.expensetracker.data.entity.CreateStatementBody
import com.jainhardik120.expensetracker.data.entity.FriendItem
import com.jainhardik120.expensetracker.data.entity.IDResult
import com.jainhardik120.expensetracker.data.entity.IndexComponents
import com.jainhardik120.expensetracker.data.entity.CategoryTimeline
import com.jainhardik120.expensetracker.data.entity.InstrumentChart
import com.jainhardik120.expensetracker.data.entity.AllocationView
import com.jainhardik120.expensetracker.data.entity.EtfEstimate
import com.jainhardik120.expensetracker.data.entity.InvestmentsOverview
import com.jainhardik120.expensetracker.data.entity.MarketChart
import com.jainhardik120.expensetracker.data.entity.MarketSnapshot
import com.jainhardik120.expensetracker.data.entity.MetalBuyPrice
import com.jainhardik120.expensetracker.data.entity.MetalCharts
import com.jainhardik120.expensetracker.data.entity.TodayEstimate
import com.jainhardik120.expensetracker.data.entity.MessageError
import com.jainhardik120.expensetracker.data.entity.Result
import com.jainhardik120.expensetracker.data.entity.SMSNotificationBody
import com.jainhardik120.expensetracker.data.entity.SmsInsertHints
import com.jainhardik120.expensetracker.data.entity.SmsNotificationsResponse
import com.jainhardik120.expensetracker.data.entity.UpdateSmsNotificationBody
import com.jainhardik120.expensetracker.data.entity.BulkSplitBody
import com.jainhardik120.expensetracker.data.entity.SplitFields
import com.jainhardik120.expensetracker.data.entity.SplitItem
import com.jainhardik120.expensetracker.data.entity.StatementFilters
import com.jainhardik120.expensetracker.data.entity.StatementsResponse
import com.jainhardik120.expensetracker.data.entity.SummaryResponse
import com.jainhardik120.expensetracker.data.entity.TimelineDay
import com.jainhardik120.expensetracker.data.entity.WidgetSummary

interface ExpenseTrackerAPI {
    suspend fun matchAttachment(body: AttachmentMatchBody): Result<AttachmentMatchResponse, MessageError>
    suspend fun createAttachment(body: CreateAttachmentBody): Result<CreateAttachmentResult, MessageError>
    suspend fun sendNotification(body: SMSNotificationBody): Result<IDResult, MessageError>
    suspend fun getStatements(
        page: Int,
        perPage: Int,
        filters: StatementFilters = StatementFilters()
    ): Result<StatementsResponse, MessageError>
    suspend fun getSummary(start: String? = null, end: String? = null): Result<SummaryResponse, MessageError>
    suspend fun getChartData(start: String, end: String): Result<ChartData, MessageError>
    suspend fun createStatement(body: CreateStatementBody): Result<List<IDResult>, MessageError>
    suspend fun updateStatement(
        id: String,
        body: CreateStatementBody
    ): Result<List<IDResult>, MessageError>

    suspend fun deleteStatement(id: String): Result<Unit, MessageError>
    suspend fun createSelfTransfer(body: CreateSelfTransferBody): Result<List<IDResult>, MessageError>
    suspend fun updateSelfTransfer(
        id: String,
        body: CreateSelfTransferBody
    ): Result<List<IDResult>, MessageError>

    suspend fun deleteSelfTransfer(id: String): Result<Unit, MessageError>
    suspend fun getWidgetSummary(
        dayStart: String,
        dayEnd: String
    ): Result<WidgetSummary, MessageError>

    suspend fun getInvestments(): Result<InvestmentsOverview, MessageError>
    suspend fun getTodayEstimate(): Result<TodayEstimate, MessageError>
    suspend fun getEtfEstimate(): Result<EtfEstimate, MessageError>
    suspend fun getAllocation(): Result<AllocationView, MessageError>
    suspend fun getMarkets(): Result<MarketSnapshot, MessageError>
    suspend fun getMetalCharts(metal: String, range: String): Result<MetalCharts, MessageError>
    suspend fun getMetalBuyPrices(): Result<List<MetalBuyPrice>, MessageError>
    suspend fun getMarketChart(key: String, range: String): Result<MarketChart, MessageError>
    suspend fun getIndexComponents(key: String, range: String): Result<IndexComponents, MessageError>
    suspend fun getInstrumentChart(
        kind: String,
        code: String,
        isRsu: Boolean,
        range: String
    ): Result<InstrumentChart, MessageError>
    suspend fun getCategoryTimeline(category: String, range: String): Result<CategoryTimeline, MessageError>

    suspend fun getAccounts(): Result<List<AccountItem>, MessageError>
    suspend fun getFriends(): Result<List<FriendItem>, MessageError>
    suspend fun getStatementTimeline(
        filters: StatementFilters,
        timezone: String
    ): Result<List<TimelineDay>, MessageError>

    suspend fun getSplits(statementId: String): Result<List<SplitItem>, MessageError>
    suspend fun createSplit(statementId: String, fields: SplitFields): Result<List<IDResult>, MessageError>
    suspend fun updateSplit(splitId: String, fields: SplitFields): Result<List<IDResult>, MessageError>
    suspend fun deleteSplit(splitId: String): Result<Unit, MessageError>
    suspend fun bulkSplit(body: BulkSplitBody): Result<Unit, MessageError>

    suspend fun getCategories(): Result<List<String>, MessageError>
    suspend fun getTags(): Result<List<String>, MessageError>

    suspend fun getSmsNotifications(
        page: Int,
        perPage: Int,
        status: String?
    ): Result<SmsNotificationsResponse, MessageError>

    suspend fun updateSmsNotification(
        id: String,
        body: UpdateSmsNotificationBody
    ): Result<IDResult, MessageError>

    suspend fun getSmsInsertHints(id: String): Result<SmsInsertHints, MessageError>
}

