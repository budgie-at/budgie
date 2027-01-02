cmake_minimum_required(VERSION 3.22.1)
project(budgie_finance_engine CXX)

add_library(budgie_finance_engine SHARED bridge.cpp)
target_compile_features(budgie_finance_engine PRIVATE cxx_std_17)
target_compile_options(budgie_finance_engine PRIVATE -ffp-contract=off)
target_include_directories(budgie_finance_engine PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../../../../../../finance-engine/cpp)
target_link_options(budgie_finance_engine PRIVATE -Wl,-z,max-page-size=16384)
